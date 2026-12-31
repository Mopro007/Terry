# Terry

Terry finds new research in your field, ranks it by how well it would work as a video, writes one-minute scripts with a source for every claim, and records you with a teleprompter over the camera.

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

People without an account see the landing page at Terry's address, with an install button and the steps for each device. On an iPhone, open Terry in Safari, then **Share > Add to Home Screen**. The installed app opens at signing up, or at signing in on a device that was used before. To check how a phone records, open `/record-test`. It needs no account and uploads nothing.

## Let people in

Anyone can sign up at `/sign-up`: a code by email, a password, at least one own Claude, Gemini or OpenAI key, and the terms at `/terms`. Until all of that is done, Terry stays closed for them. The owner (the account made during setup) skips these steps. Everyone has their own papers, scripts, chats, settings and dashboard.

Sign-up opens once Terry can send email. Render's free plan blocks mail ports, so a small script in a Gmail account does it, for about 100 emails a day:

1. In Render, open terry-web, then **Environment**, and copy `MAIL_SECRET`. The Blueprint creates it.
2. On [script.google.com](https://script.google.com/), signed in to the Gmail account that should send the emails, start a **New project** and paste [`scripts/mail.gs`](scripts/mail.gs). Put the secret in its first line of code.
3. Choose **Deploy > New deployment > Web app**, with **Execute as: Me** and **Who has access: Anyone**. Google asks you to allow the script to send email.
4. Copy the web app's URL into `MAIL_URL` in Render.

- Each AI request, including the weekly run, is paid by the person it is for. Without a key it stops. The keys in the environment work only for the owner.
- Saved keys are encrypted with `KEYS_SECRET`. If you deployed before it existed, sync the Blueprint or add it to terry-web yourself, as a long random text. If it changes, everyone has to paste their keys again.
- Limits: 50 sign-up codes a day, 10 codes and 3 new accounts a day from one network, 5 codes a day for one address.
- The terms are in `web/src/terms.js`. Raise `VERSION` after a change, and everyone is asked again.
- If email doesn't work, `npm run reset-password -- person@example.com` sets a new password, with your `MONGODB_URI` in `.env`.

## Fields and voices

Everyone picks a field at sign-up and can change it in **Settings**. `server/fields.js` holds the ready fields: where to look for papers, the search words, what counts as relevant, and the topics for Trends. To add one, add an entry there. Someone can also describe a field in their own words, and an AI sets up the same things with their key (`ai/terry_ai/fields.py`). Terry reads arXiv, bioRxiv, medRxiv and Hugging Face, so fields such as history or law bring few papers.

People also describe how they talk, or paste a sample, and their scripts follow it. The owner's voice is built in (`ai/terry_ai/style/owner/`) and used only for the owner.

## See who uses Terry

The owner has an admin page at `/admin`: how many accounts there are, who is active, how much each person uses Terry, and what the AI work costs. It only counts, and never shows anyone's keys, papers, scripts or chats. The owner can suspend an account there, which signs the person out and stops their runs and AI requests, and restore it later. Nothing is deleted.

## Problem reports

The page `/about` explains Terry and has a form to report problems. Reports are saved in the database, each with a status, and only the owner can read them, at `/reports`. The owner also gets an email for each new one, if email is set up. One person can send ten a day.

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
