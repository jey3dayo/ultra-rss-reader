# Subscription tag folder sync

- In Settings → Accounts, choose a private sync folder under Subscription tag sync. Select the same folder for the same FreshRSS account on each device. This does not change your FreshRSS subscriptions, categories, or server data.
- Tags already present on different devices are combined. If two tag IDs have the same name, the app retains both sets of assignments and asks you to confirm a merge.
- Pause stops this app's access to the folder. When resuming, choose which edits made during the pause to share. Initially none are selected. A new tag must be selected before its assignments can be shared. A sync provider may continue copying files it already holds.
- Cross-account transfers use the manual JSON tool. A subscription that does not exist locally is never created by tag sync.
- Files live under `urr-feed-tags-v1/<account digest>/ops/<device UUID>/<sequence>.json`. The account digest is derived from the FreshRSS server and user, and the subscription digest is derived from the provider's opaque subscription ID. Digests are not encryption; do not share this folder. Do not edit, delete, move, or rename operation files while in use. A file being absent is not a deletion.
- Pick a writable folder on a filesystem that supports hard links for atomic no-overwrite writes, like the existing Local sync folder. The app displays a local warning if sync files cannot be read or written; FreshRSS sync can continue.
- Subscription tags are not article labels. Article text, URLs, usernames and credentials are not read from or written into the operation files. Names you choose are stored as typed, so avoid putting secrets in tag names.
