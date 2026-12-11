import type { LanguageCode } from '../types/language';
import { shuffleWith } from '../utils/random';

/**
 * Lines from the language, set between the chapters.
 *
 * A session of grammar is a session of machinery: markers, orders, exceptions.
 * None of it is why anybody started. A line of Du Fu or a proverb your
 * grandmother would recognise is a reminder that the machinery was built by
 * people who had something to say, and it costs twenty seconds.
 *
 * ## Why these are written down rather than generated
 *
 * Because a model asked for "a quote from a famous expert on Chinese" will
 * produce one. It will be fluent, it will be attributed to a real person, and
 * it will not exist. Fabricating a quotation and putting a real name under it
 * is the one failure here that a learner cannot catch — they are reading this
 * precisely because they do not yet know the language well enough to check.
 *
 * So every line below is either a proverb, which belongs to nobody, or comes
 * from a text that can be named and looked up. The source is part of the data
 * and is shown on screen, which is both a courtesy and a way of keeping this
 * file honest: a line that cannot be sourced cannot be added.
 */

export interface Voice {
  id: string;
  languageCode: LanguageCode;
  /** The line as it is written in the language. */
  text: string;
  /** Pronunciation, where the script does not give it away. */
  reading?: string;
  /** The sense in English. Not a literary translation — what it says. */
  translation: string;
  /** Who said it, or the word for "proverb" where nobody did. */
  who: string;
  /** Three words on who that was, where a name alone means nothing. */
  note?: string;
  /** Where it is from, so a reader can go and check it. */
  source: string;
}

const MANDARIN: Voice[] = [
  {
    id: 'zh-lunyu-xue',
    languageCode: 'zh',
    text: '学而不思则罔，思而不学则殆。',
    reading: 'xué ér bù sī zé wǎng, sī ér bù xué zé dài',
    translation: 'Study without thinking and you are lost; think without studying and you are in danger.',
    who: '孔子 Confucius',
    note: 'teacher, 551–479 BC',
    source: 'Analects 論語, Book II',
  },
  {
    id: 'zh-laozi-qianli',
    languageCode: 'zh',
    text: '千里之行，始于足下。',
    reading: 'qiān lǐ zhī xíng, shǐ yú zú xià',
    translation: 'A thousand-mile journey starts under your feet.',
    who: '老子 Laozi',
    source: 'Daodejing 道德經, chapter 64',
  },
  {
    id: 'zh-xunzi-kuibu',
    languageCode: 'zh',
    text: '不积跬步，无以至千里。',
    reading: 'bù jī kuǐ bù, wú yǐ zhì qiān lǐ',
    translation: 'Without piling up half-steps, there is no reaching a thousand miles.',
    who: '荀子 Xunzi',
    note: 'philosopher, 3rd century BC',
    source: 'Xunzi 荀子, "An Exhortation to Learning"',
  },
  {
    id: 'zh-luxun-lu',
    languageCode: 'zh',
    text: '其实地上本没有路；走的人多了，也便成了路。',
    reading: 'qíshí dì shàng běn méiyǒu lù; zǒu de rén duō le, yě biàn chéng le lù',
    translation: 'There was never a road on the ground. Enough people walk, and it becomes one.',
    who: '鲁迅 Lu Xun',
    note: 'writer, 1881–1936',
    source: 'My Old Home 故鄉 (1921)',
  },
  {
    id: 'zh-lunyu-wengu',
    languageCode: 'zh',
    text: '温故而知新。',
    reading: 'wēn gù ér zhī xīn',
    translation: 'Go back over the old, and understand something new.',
    who: '孔子 Confucius',
    source: 'Analects 論語, Book II',
  },
  {
    id: 'zh-shuo-baibian',
    languageCode: 'zh',
    text: '读书百遍，其义自见。',
    reading: 'dú shū bǎi biàn, qí yì zì xiàn',
    translation: 'Read it a hundred times and the meaning shows itself.',
    who: '董遇 Dong Yu',
    note: 'scholar, 3rd century',
    source: 'quoted in the commentary to Records of the Three Kingdoms 三國志',
  },
];

const JAPANESE: Voice[] = [
  {
    id: 'ja-keizoku',
    languageCode: 'ja',
    text: '継続は力なり。',
    reading: 'keizoku wa chikara nari',
    translation: 'Keeping at it is itself a strength.',
    who: 'ことわざ',
    note: 'a proverb',
    source: 'Japanese proverb',
  },
  {
    id: 'ja-nanakorobi',
    languageCode: 'ja',
    text: '七転び八起き。',
    reading: 'nana korobi ya oki',
    translation: 'Fall down seven times, get up eight.',
    who: 'ことわざ',
    note: 'a proverb',
    source: 'Japanese proverb',
  },
  {
    id: 'ja-basho-furuike',
    languageCode: 'ja',
    text: '古池や蛙飛びこむ水の音',
    reading: 'furu ike ya kawazu tobikomu mizu no oto',
    translation: 'The old pond — a frog jumps in — the sound of water.',
    who: '松尾芭蕉 Matsuo Bashō',
    note: 'poet, 1644–1694',
    source: 'composed 1686',
  },
  {
    id: 'ja-fukuzawa',
    languageCode: 'ja',
    text: '天は人の上に人を造らず、人の下に人を造らず。',
    reading: 'ten wa hito no ue ni hito o tsukurazu, hito no shita ni hito o tsukurazu',
    translation: 'Heaven made no one above anybody and no one below them.',
    who: '福沢諭吉 Fukuzawa Yukichi',
    note: 'writer, 1835–1901',
    source: 'An Encouragement of Learning 学問のすゝめ (1872)',
  },
  {
    id: 'ja-zeami-shoshin',
    languageCode: 'ja',
    text: '初心忘るべからず。',
    reading: 'shoshin wasuru bekarazu',
    translation: 'Do not forget what it was like to be a beginner.',
    who: '世阿弥 Zeami',
    note: 'playwright, c. 1363–1443',
    source: 'Kakyō 花鏡 (1424)',
  },
  {
    id: 'ja-chiri',
    languageCode: 'ja',
    text: '塵も積もれば山となる。',
    reading: 'chiri mo tsumoreba yama to naru',
    translation: 'Even dust, piled up, becomes a mountain.',
    who: 'ことわざ',
    note: 'a proverb',
    source: 'Japanese proverb',
  },
];

const KOREAN: Voice[] = [
  {
    id: 'ko-sejong',
    languageCode: 'ko',
    text: '우리나라의 말이 중국과 달라, 한자와는 서로 통하지 아니한다.',
    translation:
      'The speech of our country differs from that of China, and does not fit the Chinese characters.',
    who: '세종대왕 King Sejong',
    note: 'reigned 1418–1450',
    source: 'preface to the Hunminjeongeum 훈민정음 (1446), in modern Korean',
  },
  {
    id: 'ko-sijak',
    languageCode: 'ko',
    text: '시작이 반이다.',
    translation: 'Starting is half of it.',
    who: '속담',
    note: 'a proverb',
    source: 'Korean proverb',
  },
  {
    id: 'ko-cheonri',
    languageCode: 'ko',
    text: '천 리 길도 한 걸음부터.',
    translation: 'A thousand-li road also starts with one step.',
    who: '속담',
    note: 'a proverb',
    source: 'Korean proverb',
  },
  {
    id: 'ko-ganeun-mal',
    languageCode: 'ko',
    text: '가는 말이 고와야 오는 말이 곱다.',
    translation: 'The words that come back are kind only if the words that go out were.',
    who: '속담',
    note: 'a proverb',
    source: 'Korean proverb',
  },
  {
    id: 'ko-tikkeul',
    languageCode: 'ko',
    text: '티끌 모아 태산.',
    translation: 'Specks of dust gathered make a great mountain.',
    who: '속담',
    note: 'a proverb',
    source: 'Korean proverb',
  },
  {
    id: 'ko-baeum',
    languageCode: 'ko',
    text: '아는 길도 물어 가라.',
    translation: 'Even on a road you know, ask the way.',
    who: '속담',
    note: 'a proverb',
    source: 'Korean proverb',
  },
];

const VIETNAMESE: Voice[] = [
  {
    id: 'vi-di-mot-ngay',
    languageCode: 'vi',
    text: 'Đi một ngày đàng, học một sàng khôn.',
    translation: 'Go a day down the road, come back with a basketful of sense.',
    who: 'Tục ngữ',
    note: 'a proverb',
    source: 'Vietnamese proverb',
  },
  {
    id: 'vi-hoc-an',
    languageCode: 'vi',
    text: 'Học ăn, học nói, học gói, học mở.',
    translation: 'Learn to eat, to speak, to wrap, to unwrap.',
    who: 'Tục ngữ',
    note: 'a proverb',
    source: 'Vietnamese proverb',
  },
  {
    id: 'vi-mai-sat',
    languageCode: 'vi',
    text: 'Có công mài sắt, có ngày nên kim.',
    translation: 'Grind at the iron long enough and one day you have a needle.',
    who: 'Tục ngữ',
    note: 'a proverb',
    source: 'Vietnamese proverb',
  },
  {
    id: 'vi-mot-cay',
    languageCode: 'vi',
    text: 'Một cây làm chẳng nên non, ba cây chụm lại nên hòn núi cao.',
    translation: 'One tree makes no hill; three together make a high mountain.',
    who: 'Ca dao',
    note: 'a folk verse',
    source: 'Vietnamese folk verse',
  },
  {
    id: 'vi-nguyen-du',
    languageCode: 'vi',
    text: 'Chữ tâm kia mới bằng ba chữ tài.',
    translation: 'That word "heart" is worth three of the word "talent".',
    who: 'Nguyễn Du',
    note: 'poet, 1766–1820',
    source: 'The Tale of Kiều truyện Kiều, closing lines',
  },
  {
    id: 'vi-tieng-chao',
    languageCode: 'vi',
    text: 'Tiếng chào cao hơn mâm cỗ.',
    translation: 'A greeting stands higher than the banquet tray.',
    who: 'Tục ngữ',
    note: 'a proverb',
    source: 'Vietnamese proverb',
  },
];

const ALL: Voice[] = [...MANDARIN, ...JAPANESE, ...KOREAN, ...VIETNAMESE];

export function voicesFor(languageCode: LanguageCode): Voice[] {
  return ALL.filter((voice) => voice.languageCode === languageCode);
}

export function findVoice(id: string): Voice | undefined {
  return ALL.find((voice) => voice.id === id);
}

/**
 * A handful for one sitting, in no fixed order and without repeats.
 *
 * Shuffled rather than cycled because a fixed rotation is noticed within a
 * week and then skipped. Where more are asked for than exist, the list runs
 * out rather than looping: two chapters that close on the same proverb read
 * as a bug, and an absent line costs nothing.
 */
export function pickVoices(
  languageCode: LanguageCode,
  options: { count: number; seed?: number } = { count: 1 },
): Voice[] {
  const pool = voicesFor(languageCode);
  return shuffleWith(options.seed ?? 1)(pool).slice(0, Math.max(0, options.count));
}
