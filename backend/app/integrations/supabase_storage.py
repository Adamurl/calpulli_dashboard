"""Server-only access to one folder in the private document library."""

import re
from datetime import datetime

import httpx
from pydantic import BaseModel, TypeAdapter


class StorageUnavailable(Exception):
    pass


class ObjectMissing(Exception):
    pass


class Metadata(BaseModel):
    size: int
    mimetype: str


class StoredObject(BaseModel):
    name: str
    created_at: datetime | None = None
    metadata: Metadata | None


_objects = TypeAdapter(list[StoredObject])


class DocumentFolder:
    bucket = "document_library"

    def __init__(self, client: httpx.Client, url: str, key: str, *, folder: str):
        if not re.fullmatch(r"[a-z0-9_-]+", folder):
            raise ValueError("Expected one folder name")
        self.client = client
        self.base = url.rstrip("/") + "/storage/v1"
        self.folder = folder
        self.headers = {"apikey": key}
        if not key.startswith("sb_secret_"):
            self.headers["Authorization"] = f"Bearer {key}"

    def _request(
        self, method: str, path: str, *, headers: dict[str, str] | None = None, **kwargs
    ) -> httpx.Response:
        try:
            response = self.client.request(
                method,
                self.base + path,
                headers=self.headers | (headers or {}),
                **kwargs,
            )
        except httpx.HTTPError:
            raise StorageUnavailable from None
        if not response.is_success:
            raise StorageUnavailable
        return response

    def verify_private(self) -> None:
        response = self._request("GET", f"/bucket/{self.bucket}")
        try:
            details = response.json()
            if not isinstance(details, dict) or details.get("public") is not False:
                raise StorageUnavailable
        except ValueError:
            raise StorageUnavailable from None

    def list_objects(self, offset: int, limit: int) -> list[StoredObject]:
        response = self._request(
            "POST",
            f"/object/list/{self.bucket}",
            json={
                "prefix": self.folder,
                "offset": offset,
                "limit": limit,
                "sortBy": {"column": "created_at", "order": "desc"},
            },
        )
        try:
            return _objects.validate_json(response.content)
        except ValueError:
            raise StorageUnavailable from None

    def _path(self, key: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", key):
            raise ValueError("Expected a document key without a path")
        return f"{self.folder}/{key}"

    def upload(self, key: str, content: bytes, mime: str) -> None:
        self._request(
            "POST",
            f"/object/{self.bucket}/{self._path(key)}",
            content=content,
            headers={"Content-Type": mime, "x-upsert": "false", "cache-control": "max-age=0"},
        )

    def download(self, key: str, *, max_bytes: int) -> bytes:
        url = f"{self.base}/object/authenticated/{self.bucket}/{self._path(key)}"
        data = bytearray()
        try:
            with self.client.stream("GET", url, headers=self.headers) as response:
                if response.status_code in (400, 404):
                    raise ObjectMissing
                if not response.is_success:
                    raise StorageUnavailable
                for chunk in response.iter_bytes(chunk_size=65_536):
                    if len(data) + len(chunk) > max_bytes:
                        raise StorageUnavailable
                    data.extend(chunk)
        except httpx.HTTPError:
            raise StorageUnavailable from None
        return bytes(data)

    def remove(self, key: str) -> None:
        self._request("DELETE", f"/object/{self.bucket}", json={"prefixes": [self._path(key)]})
