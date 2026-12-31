# Terry

Terry finds new research where AI meets neuroscience, ranks it by how well it would work as a video, writes one-minute scripts with a source for every claim, and records you with a teleprompter over the camera.

## Start it on your computer

You need [Node.js](https://nodejs.org/) 22.12 or newer and [uv](https://docs.astral.sh/uv/getting-started/installation/).

```bash
npm run setup   # installs everything and creates .env
npm start       # then open http://localhost:3000
```

Terry works right away with ten sample papers. No key and no database account needed.

## Paste your API key

Open `.env` in this folder, paste your Claude key after `ANTHROPIC_API_KEY=`, and run `npm start` again. You can also paste it in Terry's **Settings**. The samples disappear and Terry looks for real papers. Git ignores `.env`, so your key never reaches GitHub.

Other values in `.env` are optional: a Gemini key (rates papers for free, and lets you compare two scripts), an OpenAI key (its models can do the same work), an OpenAlex key (citation counts), and `MONGODB_URI` (without it, Terry runs its own local MongoDB and keeps the data in `.data/`).

## Put it online

The camera works on a phone only over https, so using Terry on your phone needs a deploy. [`render.yaml`](render.yaml) describes two free Render services.

1. Create a free MongoDB Atlas cluster and copy its connection string.
2. In Render, choose **New > Blueprint** and pick this repository. Render asks for `MONGODB_URI`, `ANTHROPIC_API_KEY` and the optional keys.
3. Open terry-web, copy `SETUP_CODE` from **Environment**, open Terry's address and create your account.
4. On [cron-job.org](https://cron-job.org/), call `https://YOUR-TERRY-WEB-ADDRESS/health` every 10 minutes from 07:00 to 01:00. It keeps Terry awake and starts the weekly run. All day would use up Render's 750 free hours.

On an iPhone, open Terry in Safari, then **Share > Add to Home Screen**. To check how a phone records, open `/record-test`. It needs no account and uploads nothing.

## Invite people

In **Settings**, the owner (the account made during setup) can create an invite link. Everyone who joins has their own papers, scripts, chats and settings, and starts with samples until they paste their own Claude, Gemini or OpenAI key in **Settings**.

- Each AI request, including the weekly run, is paid by the person it is for. Without a key it stops. The keys in the environment work only for the owner.
- Saved keys are encrypted with `KEYS_SECRET`. If you deployed before it existed, sync the Blueprint or add it to terry-web yourself, as a long random text. If it changes, everyone has to paste their keys again.
- Terry sends no email. If someone forgets their password, run `npm run reset-password -- person@example.com` with your `MONGODB_URI` in `.env`.

## See who uses Terry

The owner has an admin page at `/admin`: how many accounts there are, who is active, how much each person uses Terry, and what the AI work costs. It only counts, and never shows anyone's keys, papers, scripts or chats. The owner can suspend an account there, which signs the person out and stops their runs and AI requests, and restore it later. Nothing is deleted.

## How it works

```text
phone or laptop ──> terry-web (Express, React, MongoDB) <──> terry-ai (Python, FastAPI) ──> Claude, Gemini, OpenAI, arXiv, …
```

- `web/`: the React app. `Stage.jsx` is the teleprompter, and `recorder.js` holds the camera code. `Editor.jsx` and `edit/` cut silences and add captions, transitions and animations on the phone itself, with WebCodecs ([Mediabunny](https://mediabunny.dev)) and a small Whisper model, so the server never sees a video. For animations the server gets only the spoken words, and the AI answers with a plan of scenes that `edit/draw.js` draws. When you mention the paper, `edit/paper.js` shows its first page with the title and abstract in yellow: `ai/` draws that page from the free PDF, without AI. The songs in `edit/music/` are CC0, with their sources in `edit/music.js`. `edit/library.js` searches 7,142 more songs of the Free Music Archive (CC0 and CC BY only), which the phone loads from two copies on Hugging Face.
- `server/`: Express. Only this service touches the database. `keys.js` encrypts people's AI keys, and `ai.js` adds the right ones to every request. `runs.js` decides each step of the weekly run, and `scoring.js` holds the virality score.
- `ai/`: the Python service, [described here](ai/README.md). It keeps nothing, so a run that stops halfway continues from the last saved step.

## Develop

```bash
npm run dev             # reloads on every change, at http://localhost:5173
npm test                # server tests, against a real MongoDB, and video editing tests
cd ai && uv run pytest  # Python tests
npm run reset-password  # stop Terry first if you use the local database
```

The tests never call a paid API.
