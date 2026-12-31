/** The terms and the disclaimer. The server reads VERSION too: after a change here, raise it, and everyone is asked again. */
export const VERSION = '2026-12-31'
export const OWNER = { name: 'Mohammed Hasan Hamel', email: 'mh24181@auis.edu.krd' }

export const DISCLAIMER = [
  'Terry is a beta. Things can break, change or disappear, so keep your own copy of work that matters.',
  'AI writes the ratings, briefs, scripts and chat answers, and AI makes mistakes. Check every claim against the paper before you publish it.',
  'You pay your AI provider for what Terry does with your key. The costs and the credit left that Terry shows are estimates. Only your provider knows the real numbers.',
  'Nothing in Terry is medical, legal or financial advice.',
]

export const TERMS = [
  ['Who runs Terry', [`Terry is owned and run by ${OWNER.name}, an independent developer based in Iraq. For questions about Terry, these terms or your data, write to ${OWNER.email}.`]],
  ['What Terry does', ['Terry finds new research papers, rates them, helps you write a short video script about one, and helps you record and edit the video. It is free. You bring your own AI key.']],
  ['Your account', [
    'You must be at least 18, and use an email address that is yours. Keep your password to yourself. You are responsible for what happens in your account.',
    'You can delete your account in the dashboard at any time.',
  ]],
  ['Your AI keys', [
    'You need at least one key from Anthropic (Claude), Google (Gemini) or OpenAI. It must be yours to use, and that company’s own terms apply to it.',
    'Terry stores your key encrypted, never shows it again, and uses it only for your work: rating papers, writing briefs and scripts, planning animations and answering your questions. Rating also happens in your weekly search, when you are not there.',
    'Set a spending limit with your provider as well. You can set a monthly limit in Terry, but it relies on estimates.',
  ]],
  ['What you make', [
    'Your scripts and videos are yours, as far as the law and your AI provider’s terms allow. You decide what you publish, and you are responsible for it.',
    'Papers, their pictures and the songs belong to their authors. Name the paper, follow its license, and credit the artist when Terry says a song needs it.',
  ]],
  ['What is not allowed', [
    'Don’t use Terry to break the law, to deceive or harm people, to present false claims as research, or to use somebody else’s key or account. Don’t try to break into Terry, overload it or get around its limits.',
  ]],
  ['Your data', [
    'Terry stores your email address, a scrambled form of your password, your encrypted keys, your settings, and your papers, ratings, scripts, chats and AI usage. For one day it also keeps a scrambled form of your internet address when you ask for a code, and it keeps the one you signed up from with your account. Both are only there to limit abuse.',
    'If you report a problem, Terry stores your report with your email address, your device and your browser, and sends it to the owner by email.',
    'Your videos stay on your device. Terry never uploads them. When you ask for animations, the words you say in the video go to your AI provider as text.',
    'These companies process data for Terry: Render runs the app, MongoDB Atlas stores the database, Google sends the emails, and your AI provider gets the papers, scripts and questions it works on, and what you wrote about your field and your voice. Captions and songs are downloaded to your device from Hugging Face. On its free tier, Google may use what you send to Gemini to improve its products.',
    'The owner can see your email address, when you joined and were last active, your account’s status, which providers you have connected, and how much you used Terry. The owner’s pages never show your keys, scripts, papers, chats or videos.',
    'Terry has no ads and does not sell your data. It uses one cookie, which keeps you signed in. You can download your data in the dashboard. When you delete your account, your data is deleted from the database.',
  ]],
  ['No guarantee', [
    'Terry is offered as it is. It may be slow, wrong or offline, and it may lose data. As far as the law allows, the owner is not liable for losses that come from using Terry, such as AI costs, lost work or something you published.',
  ]],
  ['Changes and ending', [
    'These terms can change. Terry then shows you the new ones and asks you to agree before you go on.',
    'The owner can suspend or close an account that breaks these terms, and can stop Terry at any time.',
  ]],
]
