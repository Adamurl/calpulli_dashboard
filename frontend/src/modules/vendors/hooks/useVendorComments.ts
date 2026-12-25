import { useState } from "react";
import { ApiError, apiFetch } from "../../../shared/api/apiClient";
import { vendorCommentSchema } from "../api/vendorApi";
import type { VendorComment } from "../api/vendorApi";
export function useVendorComments(commentPath: `/api/v1/${string}`) {
  const [posted, setPosted] = useState<VendorComment[]>([]);
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState("");
  async function post(body: string) {
    setError("");
    setPosting(true);
    try {
      const response = await apiFetch(commentPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const comment = vendorCommentSchema.parse(await response.json());
      setPosted((current) => [...current, comment]);
      setDraft("");
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : "Unable to post the comment. Try again.",
      );
    } finally {
      setPosting(false);
    }
  }

  return {
    posted,
    draft,
    setDraft,
    posting,
    error,
    clearError: () => setError(""),
    post,
  };
}
