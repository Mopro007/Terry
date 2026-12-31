/**
 * Search the songs of the Free Music Archive that may be used in videos, also in ones that earn money: CC0 and CC BY.
 * Songs under NC, ND and SA licenses are not in `library.json`. The archive has no public search for apps, so the list and
 * the files come from two copies on Hugging Face, at fixed versions.
 */
import file from './music/library.json?url'

const COPIES = {
  free: 'https://huggingface.co/datasets/Lucasgitguy-co/FMA-CC0-Text-to-Music/resolve/c0db247d55ca7fe6c07dfbd7890c95569210aefc/audio/',
  credit: 'https://huggingface.co/datasets/Lucasgitguy-co/FMA-CC-BY-Text-to-Music/resolve/a016b4627b903ee95a44b362fd584810bc903b67/audio/',
}
export const GENRES = ['Ambient', 'Electronic', 'Classical', 'Soundtrack', 'Hip-Hop', 'Jazz', 'Folk', 'Pop', 'Rock']

// People search for moods, but few artists wrote one down. These words stand near them.
const NEAR = {
  calm: ['relaxing', 'chill', 'peaceful', 'ambient', 'soft'], relaxing: ['calm', 'chill', 'peaceful', 'ambient'], happy: ['upbeat', 'cheerful', 'fun', 'joy'],
  energetic: ['upbeat', 'energy', 'dance'], upbeat: ['happy', 'energy', 'dance'], inspiring: ['uplifting', 'inspirational', 'hope', 'happy'],
  motivational: ['uplifting', 'inspirational', 'hope', 'upbeat'], epic: ['cinematic', 'orchestral', 'dramatic'], cinematic: ['film', 'soundtrack', 'orchestral'],
  sad: ['melancholy', 'melancholic', 'emotional'], focus: ['study', 'ambient', 'minimal'], study: ['focus', 'ambient', 'minimal'],
  corporate: ['upbeat', 'background', 'podcast'], lofi: ['lo fi'], hiphop: ['hip hop'], science: ['space', 'technology', 'futuristic'], technology: ['tech', 'futuristic', 'electronic'],
}

const plain = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Make the songs of `library.json` ready to search. `cut`: the bytes to load, so that a phone never has to open more than three minutes. */
export function songs({ licenses, songs: rows }) {
  return rows.map(([id, name, artist, genres, tags, length, license, instrumental, cut, page]) => {
    const free = licenses[license].includes('/publicdomain/')
    return {
      id, name, artist, genres, length, free, instrumental: Boolean(instrumental), cut, license: licenses[license],
      source: `https://freemusicarchive.org/music/${page}`, url: `${COPIES[free ? 'free' : 'credit']}${id}.mp3`,
      find: [name, artist, genres, tags].map((part) => ` ${plain(part)}`),
    }
  })
}

let library
export function loadLibrary() {
  library ??= fetch(file)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then(songs)
    .catch(() => {
      library = null
      throw new Error('The song list did not load. Check your internet connection.')
    })
  return library
}

const points = (song, word) => Math.max(...song.find.map((text, i) => (text.includes(` ${word}`) ? [8, 6, 5, 4][i] : i < 2 && word.length > 2 && text.includes(word) ? 1 : 0)))

/** Songs that have every word, best first. If there are none, songs that have most of them. Songs without singing go first. */
export function search(all, query) {
  const words = plain(query).split(' ').filter(Boolean)
  if (!words.length) return []
  let most = 1
  const found = []
  for (const song of all) {
    const each = words.map((word) => points(song, word) || (NEAR[word]?.some((near) => points(song, near) > 1) ? 2 : 0))
    const count = each.filter(Boolean).length
    if (count < most) continue
    most = count
    found.push({ song, count, score: each.reduce((a, b) => a + b, song.instrumental ? 1.5 : 0) })
  }
  return found.filter((f) => f.count === most).sort((a, b) => b.score - a.score).map((f) => f.song)
}

/** What CC BY asks for: the song, the artist, the license, and that the song was changed. */
export const creditFor = (song) =>
  song && !song.free ? `Music: “${song.name}” by ${song.artist}, ${song.source}, CC BY (${song.license}), shortened` : ''
