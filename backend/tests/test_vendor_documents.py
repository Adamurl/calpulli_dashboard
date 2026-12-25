import json
from base64 import b64encode
from io import BytesIO
from zipfile import ZipFile

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.email_attachments import FILE_TYPES
from app.modules.mny.vendor_documents import valid_content
from tests.test_mny_outreach import HEADERS, outreach_app

API = "/api/v1/mny/vendor-documents"
CONTENT = b"%PDF-1.7\nexample\n%%EOF"
PDF = {
    "name": "Guía 2027.pdf",
    "content_type": "application/pdf",
    "content_base64": b64encode(CONTENT).decode(),
}
KEY = "sb_secret_fictional"
BUCKET = "/storage/v1/bucket/document_library"
OBJECT = "/storage/v1/object/document_library"


def office_package(part):
    buffer = BytesIO()
    with ZipFile(buffer, "w") as package:
        package.writestr("[Content_Types].xml", "<Types/>")
        package.writestr(part, "<document/>")
    return buffer.getvalue()


OFFICE = bytes.fromhex("D0CF11E0A1B11AE1") + bytes(504)
SAMPLES = {
    ".pdf": CONTENT,
    ".txt": "Día del evento".encode(),
    ".csv": "Name,Date\r\nVendor,2027".encode("utf-16"),
    ".doc": OFFICE,
    ".xls": OFFICE,
    ".ppt": OFFICE,
    ".docx": office_package("word/document.xml"),
    ".xlsx": office_package("xl/workbook.xml"),
    ".pptx": office_package("ppt/presentation.xml"),
    ".jpg": b"\xff\xd8\xff\xe0JFIF\xff\xd9",
    ".jpeg": b"\xff\xd8\xff\xe1Exif\xff\xd9",
    ".png": b"\x89PNG\r\n\x1a\nIHDR",
    ".gif": b"GIF89a\x01\x00\x01\x00",
    ".webp": b"RIFF\x08\x00\x00\x00WEBPVP8L",
    ".heic": b"\x00\x00\x00\x14ftypmif1\x00\x00\x00\x00heic",
}


@pytest.mark.parametrize("suffix", FILE_TYPES)
def test_staff_can_store_list_reuse_and_remove_documents(staff_auth, suffix):
    data = SAMPLES[suffix]
    mime = FILE_TYPES[suffix]
    payload = {
        "name": "Guía 2027" + suffix.upper(),
        "content_type": mime,
        "content_base64": b64encode(data).decode(),
    }
    app = outreach_app(staff_auth, supabase_storage_key=KEY)
    objects = {}
    stored_mime = mime

    def storage(request):
        path = request.url.path
        assert request.headers["apikey"] == KEY
        assert "authorization" not in request.headers
        if path == BUCKET:
            return httpx.Response(200, json={"public": False})
        if path == "/storage/v1/object/list/document_library":
            assert json.loads(request.content)["limit"] == 51
            assert json.loads(request.content)["prefix"] == "vendors"
            return httpx.Response(
                200,
                json=[{"name": "nested", "created_at": None, "metadata": None}]
                + [
                    {
                        "name": name,
                        "created_at": "2026-12-24T01:00:00Z",
                        "metadata": {"size": len(value), "mimetype": stored_mime},
                    }
                    for name, value in objects.items()
                ],
            )
        if request.method == "POST":
            assert path.startswith(OBJECT + "/vendors/")
            assert request.headers["content-type"] == mime
            assert request.headers["x-upsert"] == "false"
            objects[path.split("/")[-1]] = request.content
            return httpx.Response(200, json={})
        if request.method == "DELETE":
            assert path == OBJECT
            for key in json.loads(request.content)["prefixes"]:
                assert key.startswith("vendors/")
                objects.pop(key.removeprefix("vendors/"))
            return httpx.Response(200, json=[])
        assert path.startswith("/storage/v1/object/authenticated/document_library/vendors/")
        data = objects.get(path.split("/")[-1])
        return httpx.Response(200, content=data) if data else httpx.Response(404)

    with TestClient(app) as client, httpx.Client(transport=httpx.MockTransport(storage)) as remote:
        app.state.storage_client = remote
        assert client.get(API).status_code == 401
        client.headers.update(HEADERS)
        assert client.get(API).json() == {"items": [], "next_offset": None}
        first = client.post(API, json=payload | {"content_type": "application/octet-stream"})
        assert first.status_code == 201
        key = first.json()["id"]
        assert objects[key] == data
        assert key.endswith(suffix)
        assert client.post(API, json=payload).json()["id"] != key
        listing = client.get(API)
        assert "private" in listing.headers["cache-control"]
        assert listing.json()["items"][0]["name"] == payload["name"]
        assert "content_base64" not in listing.text
        assert client.get(f"{API}/{key}").json() == payload
        stored_mime = "application/octet-stream"
        assert client.get(API).json()["items"] == []
        stored_mime = mime
        altered_key = key.removesuffix(suffix) + (".png" if suffix == ".pdf" else ".pdf")
        assert client.get(f"{API}/{altered_key}").status_code == 404
        assert client.delete(f"{API}/{altered_key}").status_code == 404
        objects[key] = b"\0invalid"
        assert client.get(f"{API}/{key}").status_code == 422
        assert client.delete(API + "/anything.pdf").status_code == 404
        assert client.delete(f"{API}/other%2F{key}").status_code == 404
        assert client.get(f"{API}/other%2F{key}").status_code == 404
        assert client.delete(f"{API}/{key}").status_code == 204
        assert client.get(f"{API}/{key}").status_code == 404
        assert len(objects) == 1
        remaining = next(iter(objects))
        objects[remaining] = b"x" * 2_500_001
        assert client.get(API).json()["items"] == []
        assert client.get(f"{API}/{remaining}").status_code == 503


@pytest.mark.parametrize("status", [200, 401, 503])
def test_library_fails_closed_on_public_or_unavailable_storage(staff_auth, status):
    app = outreach_app(staff_auth, supabase_storage_key=KEY)

    def storage(request):
        assert request.url.path == BUCKET
        return httpx.Response(status, json={"public": True, "internal": "private upstream error"})

    with TestClient(app) as client, httpx.Client(transport=httpx.MockTransport(storage)) as remote:
        app.state.storage_client = remote
        response = client.post(API, json=PDF, headers=HEADERS)
        assert response.status_code == 503
        assert "private upstream error" not in response.text and KEY not in response.text


def test_no_storage_key_and_no_staff_access(staff_auth):
    app = outreach_app(staff_auth)
    with TestClient(app) as client:
        assert client.get(API, headers=HEADERS).status_code == 503
        app.state.settings.staff_user_ids = frozenset()
        assert client.get(API, headers=HEADERS).status_code == 403


def test_wrong_file_type_and_unsafe_uploads_never_reach_storage(staff_auth):
    app = outreach_app(staff_auth, supabase_storage_key=KEY)

    def storage(request):
        assert request.url.path == BUCKET
        return httpx.Response(200, json={"public": False})

    with (
        TestClient(app, headers=HEADERS) as client,
        httpx.Client(transport=httpx.MockTransport(storage)) as remote,
    ):
        app.state.storage_client = remote
        for bad in [
            dict(name="file.csv"),
            dict(name="../test.pdf"),
            dict(name="invalid.exe"),
            dict(content_base64="abcd"),
            dict(content_base64="@@@@"),
            dict(content_base64=b64encode(b"%PDF-1.7").decode()),
            dict(content_base64=b64encode(b"%PDF-" + b"0" * 2500000 + b"%%EOF").decode()),
        ]:
            assert client.post(API, json=PDF | bad).status_code == 422


def test_office_archives_match_the_expected_document_type():
    assert not valid_content(".docx", SAMPLES[".xlsx"])
    assert not valid_content(".docx", b"PK\x03\x04not a package")
