/**
 * Sends Terry's emails from your Gmail account. It runs at Google, not in Terry.
 * Setup: script.google.com > New project > paste this > put MAIL_SECRET from Render below >
 * Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone > Deploy.
 * Then put the web app's URL in Render as MAIL_URL.
 */
const SECRET = 'PASTE MAIL_SECRET HERE'

function doPost(e) {
  try {
    const { secret, to, subject, text } = JSON.parse(e.postData.contents)
    if (SECRET.length < 20 || secret !== SECRET) return answer({ ok: false, error: 'Wrong secret' })
    MailApp.sendEmail({ to, subject, body: text, name: 'Terry' })
    return answer({ ok: true })
  } catch (error) {
    return answer({ ok: false, error: String(error) })
  }
}

const answer = (data) => ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON)
