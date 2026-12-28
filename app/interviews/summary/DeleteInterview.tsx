import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { SessionDetails } from "../../../shared/sessions";
import { deleteInterview } from "../common/api";

export default function DeleteInterview({
  session,
}: {
  session: SessionDetails;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setDeleting(true);
    setError("");
    try {
      await deleteInterview(session.id);
      router.replace("/");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to delete interview.",
      );
      setDeleting(false);
    }
  }

  return (
    <div className="delete-interview">
      {confirming && (
        <p>
          Delete <b>{session.title}</b> permanently? The candidate link will
          stop working. This cannot be undone.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="delete-actions">
        {confirming && (
          <button
            className="secondary"
            disabled={deleting}
            onClick={() => {
              setConfirming(false);
              setError("");
            }}
          >
            Cancel
          </button>
        )}
        <button
          className="danger"
          disabled={deleting}
          onClick={confirming ? remove : () => setConfirming(true)}
        >
          <Trash2 size={16} />
          {deleting
            ? "Deleting..."
            : confirming
              ? "Confirm deletion"
              : "Delete interview"}
        </button>
      </div>
    </div>
  );
}
