# SM Write

Stage charts, a prompt script and show calling for a stage management team. It runs in the browser, keeps working offline, and syncs when a connection returns.

- **Script**: import a PDF or paste text, then mark cues, standbys and blocking with a box or an end mark. The cue text and its marker move separately. Add text at any size, colour or resize just part of it, highlight in any colour, and widen the page margins if you need room.
- **Layers**: click a layer to add a cue on it. Standbys, text and highlights belong to the layer they were made on, and hide and print with it.
- **Scene markers**: mark the line where a scene starts and ends. The start sets where the scene comes up while calling.
- **Charts**: place cast and set pieces on a scaled stage over your ground plan. See moves between charts and any performer's track. Or put people on your own PDF page, upright or sideways, for one chart or all of them, and zoom in.
- **Call**: standby and GO with the space bar, show and act clocks, and break timing. Cues and scenes are in one list, in script order; cues marked on the same words are called together, and so are cues you group on the script page by holding Shift and clicking them. Each show ends by itself after the last call, with a performance report to print or download: your notes, and the time of day every scene and cue was called. Teammates can follow live. Choose whether the script turns to each new scene. Cues only leaves the script out, which suits a phone, and still records the run.
- **Countdowns**: put one on the script and it is a step of its own when calling: it runs after the GO before it, then moves to the next call, or can be skipped. On the page it is ordinary text you can move, resize and colour.
- **Check**: finds missing standbys, numbers that don't match their standby, repeats and numbers out of order. Ignore any you meant.
- **Compare runs**: scene and show lengths side by side for every performance.
- **Files**: folders and files for the show. Roles say who manages them; anyone with the files link can preview them without an account. Mark items Team only to keep them off the link, or lock a file or folder with a password. Search, sort, star, move and download several at once as a zip.
- **Team and roles**: people join by invite link, with the role you choose. Each show has its own roles, such as Assistant Stage Manager. A role says, for the script, charts, calling, To-Do lists, files, team list, chat and settings, whether it is hidden, seen or changed. Someone with several roles gets the most any of them gives, and someone without a role sees nothing. Owners can do everything. The server checks this too, so hidden parts are never sent to people who can't see them.
- **Viewer links**: one link shows only the script, another only the files, and a third only the show details. None needs an account, and none shows anything else of the show. Owners turn them on and off on the Team tab.
- **Role templates**: admins keep a list of roles that any show's owner can bring in with a few clicks.
- **Profiles and chat**: a picture and colour for each person, a chat for each show with people's roles, and direct messages between people who share a show. Chat needs a connection.
- **Blocking**: click the Blocking layer to put the script beside the chart for the same page. Drag numbers from the tray onto both; the same number on both sides goes together, and numbers start again on every page. Every page starts with your own chart PDF. Text on a chart asks for its number and has its own font, size and colour. The chart is the same size as the script page and level with it, and the two scroll and zoom together. Switch between the script with the chart and the chart alone. Blocking is never called as a cue.
- **Chart pages and looks**: type the script page a chart belongs to, using the page numbers set for the script. Set the size of all actors with one scale, and give each one their own initials, colours, border, font and size, on every chart.
- **Schedule and checklists** (Show settings): add rehearsal and performance days, and set when each day's To-Do list starts and ends. Each day has its own checklist, for before, intermission and after. New days start with a copy of the usual list, and lists copy from one day to another. Jobs go to any number of people or roles, and whoever finishes first ticks it for all of them.
- **To-Do tab**: today's jobs for the person looking, with the time left, a progress bar, comments, and a button that messages the Stage Manager. An owner can choose, in Show settings, that jobs are only ticked while they are happening: before the show once the list starts, intermission jobs once intermission starts, and the rest once the show ends. Whoever writes the lists can open a part early, such as at a rehearsal nobody is calling.
- **Intermission**: mark where it starts and ends on the script with the Scene tool, or add it to the Scenes list. When you call, BREAK starts it and its timer, and the same button then ends it. Scene and intermission lines show on the Script page only, not while calling or in print.
- **Reminders**: when a day's list starts, when intermission starts, and when the run ends, people with jobs left get a direct message and a notification. When the last job on one of the lists is ticked, the Stage Manager gets one too, unless they ticked it. The server has to be awake to send the first one. On a host that sleeps, have a monitor such as UptimeRobot open `/healthz` every 5 minutes. That keeps the server awake, and an awake server checks for due reminders every 20 seconds. It doesn't touch the database.
- **Practice calling**: the Call screen without a report, along with a sound or video recording from the device or the Files tab. Save one practice as the right times, and later ones show how early or late each call was.
- **Pre-show**: START begins the show clock and the pre-show. Announcements and house cues, added on the Call page or ticked as Pre-show on a cue, are called first, and the first scene starts with its own press.
- **Notifications**: each person can turn them on for a phone or computer, on their profile page, to hear about new chat messages while SM Write is closed. An iPhone or iPad needs the site added to its Home Screen first. They need no setup. Admins can send a test ping, to one person or everyone, from Admin panel, Site settings.
- **Quick messages** (Call tab): one press sends "Half hour", "Places" or your own words to everyone on the show, as a notification and in the show's chat, and says who it couldn't reach. Whoever can call the show can send them and edit the list.
- **Greenroom screen**: the show details link fills a screen, upright or wide, with the time. While a show is being called it adds who is calling, the run time, act, scene and about how long until the next one, going by the last 10 runs.
- **Control Panel**: on the Call page. Type text for the greenroom screen in three sizes and any colour, with a countdown under it if you like, and save it as buttons. Choose the sound for each reminder, play one on the screen at once, or record your own. Set the words and colours for the start and end of the show. Recorded sounds are not part of a backup.
- **Control Panel on a phone**: Team and the Control Panel's Screen tab give a link that opens it full size on a phone, with a number password. It stays signed in for 12 hours after it was last used, or until the site restarts.
- **Lock on the greenroom screen**: owners give people a number password from Team, Manage. The lock in the screen's corner opens the Control Panel there, says who is signed in, and locks itself after 3 minutes. Browsers keep a page silent until someone presses something, so sign in once after opening the screen to turn its sound on.
- **Intermission length**: once intermission starts, pick 10, 15, 20 or 30 minutes or type your own. It counts from when intermission began. The greenroom screen counts down and shows when places is, and the Stage Manager gets a notification 15, 10, 5 and 2 minutes before.
- **Countdowns with cues**: hold Shift and click a countdown and the cue that starts it, then Group. It starts as that cue is called, wherever it is written.
- **Two devices**: call on one and open the Call tab on another, and the second follows along: the script turns by itself about a second behind. Each says which devices it is connected to, and which it has lost. Both need a connection. On a big screen the sidebar can be hidden.
- **Admin panel**: the first account owns the site. The owner can make other people site admins, who see everyone who has signed up and every show, and can change, suspend or delete accounts, open, change or delete shows, change who is on them, make other admins and post a notice. Nobody but the owner can change, suspend or remove the owner's account, or their place on a show. Admins can't read chats they aren't part of.
- **Suspending**: someone suspended can still sign in, but sees only the message written for them. They can appeal once, which arrives in the owner's chat with Approve and Reject.
- **Scripts that already have cues**: add a PDF with labels such as “LxQ 5 ↑” or “Stby Mics 3 & 4 ↓” typed on it, and the app offers to put each one on its layer, in the call list and in scenes. PDFs over 30 MB are stored as a smaller copy.
- **Accounts**: anyone can create one, or an admin can make the site invite only (Admin panel, Site settings).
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

Offline mode needs an `https://` address, which these hosts provide.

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

The site admin can make a reset link in the admin panel. If the admin is locked out, run this where the app's `DATABASE_URL` is set:

    npm run reset-password -- someone@example.com

## Tests

`npm test` covers the server and shared logic. `test/e2e.mjs` and `test/e2e-more.mjs` drive the whole app in a browser (each needs Playwright, and a server on its own empty database). `test/e2e-access.mjs`, `test/e2e-lists.mjs`, `test/e2e-roles.mjs` and `test/e2e-blocking.mjs` start their own server.
