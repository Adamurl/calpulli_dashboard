import { useContactMessages } from "../hooks/useContactMessages";
const receivedDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function ContactMessages() {
  const { result, openPage, retry } = useContactMessages();
  return (
    <section
      className="card live-request-list contact-messages"
      aria-labelledby="contact-messages-heading"
    >
      <h2 id="contact-messages-heading">Website contact messages</h2>
      {result.kind === "loading" ? (
        <p role="status">Loading contact messages…</p>
      ) : result.kind === "error" ? (
        <>
          <p role="alert">{result.message}</p>
          <button className="button" onClick={retry}>
            Try again
          </button>
        </>
      ) : (
        <>
          {result.data.messages.length === 0 && <p>No contact messages yet.</p>}
          {result.data.messages.map((message) => {
            const name = [message.first_name, message.last_name]
              .filter(Boolean)
              .join(" ");
            const sender =
              name || message.email || message.phone || "Website visitor";
            return (
              <details key={message.id}>
                <summary>
                  <strong>{sender}</strong>
                  <time dateTime={message.received_at}>
                    {receivedDate.format(new Date(message.received_at))}
                  </time>
                </summary>
                {message.email && message.email !== sender && (
                  <p>{message.email}</p>
                )}
                {message.phone && message.phone !== sender && (
                  <p>{message.phone}</p>
                )}
                <p className="contact-message-body">{message.message}</p>
              </details>
            );
          })}
          <div className="contact-message-pagination">
            {result.data.previous_offset !== null && (
              <button
                className="button"
                onClick={() => openPage(result.data.previous_offset)}
              >
                Newer messages
              </button>
            )}
            {result.data.next_offset !== null && (
              <button
                className="button"
                onClick={() => openPage(result.data.next_offset)}
              >
                Older messages
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
