// The unit of the managed-AI quota is one chat message, not one provider call: a message fans out into
// router, classifier, edit and repair calls that all carry the same id and so cost one message.
// The chat creates the id once per submission and passes it to every call as `studioMessageId`;
// a call without one (video narration, form drafts) gets its own.
export function newStudioMessageId(): string {
  return crypto.randomUUID();
}
