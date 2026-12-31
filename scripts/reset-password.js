/** npm run reset-password -- person@example.com (without an email: the owner): choose a new password and sign out every device. */
import readline from 'node:readline/promises'
import { hashPassword, validPassword } from '../server/auth.js'
import { connect, disconnect, Session, User } from '../server/db.js'

await connect()
try {
  const email = process.argv[2]?.trim().toLowerCase()
  const user = await User.findOne(email ? { email } : { owner: true })
  if (!user) throw new Error(email ? `There is no account for ${email}.` : 'Terry has no account yet. Open the app to create one.')
  const input = readline.createInterface({ input: process.stdin, output: process.stdout })
  const password = validPassword((await input.question(`New password for ${user.email}: `)).trim())
  input.close()
  user.passwordHash = await hashPassword(password)
  await user.save()
  await Session.deleteMany({ userId: user._id })
  console.log('Password changed. Please sign in again.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await disconnect()
}
