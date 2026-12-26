# SM Write

Stage charts, a prompt script and show calling for a stage management team. It runs in the browser, keeps working offline, and syncs when a connection returns.

- **Script**: import a PDF or paste text, then mark cues, standbys and blocking with a box or an end mark. The cue text and its marker move separately. Add text at any size, colour or resize just part of it, highlight in any colour, and widen the page margins if you need room.
- **Layers**: click a layer to add a cue on it. Standbys, text and highlights belong to the layer they were made on, and hide and print with it.
- **Scene markers**: mark the line where a scene starts and ends. The start sets where the scene comes up while calling.
- **Charts**: place cast and set pieces on a scaled stage over your ground plan. See moves between charts and any performer's track. Or put people on your own PDF page, upright or sideways, for one chart or all of them, and zoom in.
- **Call**: standby and GO with the space bar, show and act clocks, and break timing. Cues and scenes are in one list, in script order; cues marked on the same words are called together, and so are cues you group on the script page by holding Shift and clicking them. Each show ends with a performance report to print or download: your notes, and the time of day every scene and cue was called. Teammates can follow live. Choose whether the script turns to each new scene. Cues only leaves the script out, which suits a phone, and still records the run.
- **Countdowns**: put one on the script and it starts with the GO above it, and shows on the calling screen until it runs out. On the page it is ordinary text you can move, resize and colour.
- **Check**: finds missing standbys, numbers that don't match their standby, repeats and numbers out of order. Ignore any you meant.
- **Compare runs**: scene and show lengths side by side for every performance.
- **Files**: folders and files for the show. Editors manage them; anyone with the files link can preview them without an account. Mark items Team only to keep them off the link, or lock a file or folder with a password. Search, sort, star, move and download several at once as a zip.
- **Team**: owners, editors and view-only members, who join by invite link. Owners make roles, such as Deputy Stage Manager, give them to people, and choose which roles can edit.
- **Viewer links**: one link shows only the script, another shows only the files. Neither needs an account, and neither shows anything else of the show. Owners turn them on and off on the Team tab.
- **Role templates**: admins keep a list of roles that any show's owner can bring in with a few clicks.
- **Profiles and chat**: a picture and colour for each person, a chat for each show with people's roles, and direct messages between people who share a show. Chat needs a connection.
- **Admin**: the first account owns the site and is its admin. Other admins can't change that account. Admins see everyone who has signed up and every show, and can change, suspend or delete accounts, open, change or delete shows, change who is on them, make other admins and post a notice. Someone suspended can still sign in, but sees only the message you wrote for them. They can't read chats they aren't part of.
- **Scripts that already have cues**: add a PDF with labels such as “LxQ 5 ↑” or “Stby Mics 3 & 4 ↓” typed on it, and the app offers to put each one on its layer, in the call list and in scenes. PDFs over 30 MB are stored as a smaller copy.
- **Accounts**: anyone can create one, or an admin can make the site invite only (Admin, Site). Two-step sign-in, from the profile page, adds a security key or an email code.
- **Example show**: the site admin can offer one of their shows, from its Settings, as an example that anyone on the site can copy.
- **Phones**: read and download the script, call the show and chat.
- **Print and download**: the script with its cues as a PDF, charts and cue sheets, or save any of them as a PDF.

This app does not trigger lighting or sound equipment. It shows the caller what to say, and when.

## Put it on Replit

1. Get these files into a Replit project: import the GitHub repository, or create a Node.js project and upload them.
2. Add a **PostgreSQL** database from the project's Database tool. Replit then sets `DATABASE_URL` for you. Published apps lose files on disk, so the app refuses to start there without a database.
3. Publish the app, and check that the published app has `DATABASE_URL` too. The start command is `npm start`.
4. Open the published address **straight away** and create your account. The first account becomes the site's owner and admin.

To try it inside the Replit editor, open the preview in its own browser tab. Sign-in cookies don't work in the embedded preview.

## Put it somewhere else

Any host that runs Node.js 22 or newer works, such as Render, Railway or Fly. A `Dockerfile` is included.

| Setting | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL address. Needed on hosts without a permanent disk. |
| `PORT` | Port to listen on. Usually set by the host; 3000 otherwise. |
| `DATA_DIR` | Folder for the built-in database, used only when `DATABASE_URL` is not set. |
| `BREVO_API_KEY`, `MAIL_FROM` | Turn on email codes. See below. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID` | Optional. Turn on text codes, which cost money and stay hidden without these. See below. |

Offline mode needs an `https://` address, which these hosts provide.

## Email and text codes for two-step sign-in

Security keys work with no setup. Codes need a service to send them. Put these settings on your host, never in the repository. Admin, Site shows which are connected.

- **Email**: make a [Brevo](https://www.brevo.com) account and verify the address you'll send from. Set `BREVO_API_KEY` to an API key, and `MAIL_FROM` to that address, such as `Our Theatre <sm@example.com>`.
- **Text messages** (optional, paid): make a [Twilio](https://www.twilio.com) account and a Verify service in it. Set the account SID, the auth token, and the service's SID, which starts with `VA`. Twilio charges for each text, and a trial account only texts numbers you have verified.

A security key belongs to the site's address. If you move the site to a new address, people add their keys again there; recovery codes and other methods keep working.

## Run it on your own computer

    npm install
    npm start

Then open http://localhost:3000. Data is kept in `./data`.

## Using it offline

Open the show list once while online, on each laptop, and wait a moment. Every show and script is then stored on that laptop. Status in the top bar tells you where your work is: "Saved" means the server has it, and "Offline. Saved on this device" means it is waiting.

If two people change different things while apart, both changes are kept. If they change the same field, such as one performer's position in one chart, the one that syncs last wins.

The site backs each show up by itself, up to twice a day while it is being changed, and keeps the last 30 (Settings, Backups). Those are in the same database as the show, so also keep files of your own: download one before tech and before opening, or tick the box there to save one each day you open the show. A downloaded backup can include the Files tab.

The Files tab needs a connection to upload and open files. Files are stored in the database, so they count toward its size limit.

## Forgotten passwords

The site admin can make a reset link on the Admin page, and turn off two-step sign-in for someone who lost their key or phone. If the admin is locked out, run this where the app's `DATABASE_URL` is set:

    npm run reset-password -- someone@example.com

Add `two-step-off` at the end if they have lost their second step too.

## Tests

`npm test` covers the server and shared logic. `test/e2e.mjs` and `test/e2e-more.mjs` drive the whole app in a browser (each needs Playwright, and a server on its own empty database). `test/e2e-access.mjs` starts its own server.
