// WhatsApp click-to-chat helpers. WhatsApp opens with the message ready; the staff member just taps Send.
import { api } from './api.js';

let cfg = null;
export async function clubName() { try { cfg ||= await api.get('/config'); } catch { cfg = {}; } return cfg.club_name || 'Champion Sports Club Rewari'; }

const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
export const getLang = () => (get('wa_lang', 'en') === 'hi' ? 'hi' : 'en');
export const setLang = (l) => set('wa_lang', l);
export const STYLES = [['fancy', 'Fancy (full design)'], ['festive', 'Festive'], ['short', 'Short & sweet']];
export const getStyle = () => (STYLES.some((s) => s[0] === get('wa_style', 'fancy')) ? get('wa_style', 'fancy') : 'fancy');
export const setStyle = (v) => set('wa_style', v);
/** 'web' opens WhatsApp Web (reliable for emoji on Windows computers). 'app' opens wa.me, best on phones. */
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
export const getTarget = () => (['web', 'app'].includes(get('wa_target', '')) ? get('wa_target', '') : (isPhone() ? 'app' : 'web'));
export const setTarget = (v) => set('wa_target', v);

/** Valid 10-digit Indian mobile, or null. */
export function cleanPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^0+/, '').replace(/^91(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
export function waLink(phone, text, target = getTarget()) {
  const d = cleanPhone(phone); if (!d) return null;
  const q = encodeURIComponent(text);
  return target === 'web' ? `https://web.whatsapp.com/send?phone=91${d}&text=${q}` : `https://wa.me/91${d}?text=${q}`;
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text }); document.body.append(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}

const first = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const niceDate = (iso, lang) => new Date(iso + 'T00:00:00').toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' });
const ordinal = (n) => { const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'); };
const LINE = '━━━━━━━━━━━━━━';

/** Birthdays: athletes 18 and over are greeted directly (on their own number); younger ones are greeted through the parent. */
export const isAdult = (turning) => turning >= 18;
export function birthdayRecipient(b) { return isAdult(b.turning) ? (b.phone || b.parent_phone) : (b.parent_phone || b.phone); }

/** Short absence message to the father. */
export function absentMessage({ club, athlete, gender, father, date, coach, lang }) {
  const girl = gender === 'Female';
  if (lang === 'hi') {
    return `🏅 *${club}*\n\nनमस्ते ${father ? father + ' जी' : 'अभिभावक जी'}, 🙏\nआज (${niceDate(date, 'hi')}) *${athlete}* प्रैक्टिस में ${girl ? 'अनुपस्थित रही' : 'अनुपस्थित रहा'}।\nसब कुशल तो है? 💛 नियमित अभ्यास ही चैंपियन बनाता है! 💪\n\n— ${coach ? 'कोच ' + coach + ', ' : ''}${club}`;
  }
  return `🏅 *${club}*\n\nDear ${father ? 'Mr. ' + first(father) : 'Parent'}, 🙏\n*${athlete}* was absent from practice today (${niceDate(date, 'en')}).\nHope all is well! 💛 Regular practice is what makes champions. 💪\n\n— ${coach ? 'Coach ' + coach + ', ' : ''}${club}`;
}

/** Birthday wishes in three designs (fancy, festive, short), English or Hindi. */
export function birthdayMessage({ club, athlete, gender, father, turning, lang = 'en', style = 'fancy' }) {
  const adult = isAdult(turning), girl = gender === 'Female', fn = first(athlete);
  const L = (...parts) => parts.filter((x) => x !== null && x !== undefined && x !== false).join('\n');
  if (lang === 'hi') {
    const dear = adult ? `प्रिय ${fn},` : `प्रिय ${father ? father + ' जी' : 'अभिभावक जी'},`;
    const champ = adult ? 'आपको' : (girl ? 'आपकी चैंपियन बिटिया को' : 'आपके चैंपियन को');
    if (style === 'short') return L(`🎂 *जन्मदिन की बधाई, ${fn}!* 🎉`, `${adult ? '' : (father ? father + ' जी, ' : '')}${club} की ओर से ढेरों शुभकामनाएँ। खूब खेलें, खूब जीतें! 🏅`, `— *${club}*`);
    if (style === 'festive') return L('🎈🎊🎂 *जन्मदिन की हार्दिक बधाई!* 🎂🎊🎈', '', adult ? null : dear, `हमारे स्टार खिलाड़ी *${athlete}* को ${turning}वें जन्मदिन पर ढेरों शुभकामनाएँ! ✨`, 'हर दिन एक नया रिकॉर्ड बने! 🥇', '', `*${club}* परिवार का हिस्सा बनने के लिए धन्यवाद। ❤️`, 'बड़े सपने देखिए, जमकर खेलिए! 🔥');
    return L('🏆🎂 *जन्मदिन मुबारक!* 🎂🏆', LINE, `⭐ *${athlete}* ⭐`, `आज *${turning}* वर्ष ${girl ? 'की हो गईं' : 'के हो गए'}! 🎉`, '', dear, `${club} परिवार की ओर से ${champ} जन्मदिन की ढेरों शुभकामनाएँ! 🥳`, 'आपका दिन खुशियों से और आने वाला साल जीत, जोश व मुस्कान से भरा रहे!', '', '_खेलते रहिए, चमकते रहिए, जीतते रहिए!_ 💪', LINE, 'सप्रेम,', `*${club}* 🏅`);
  }
  const mr = father ? 'Mr. ' + first(father) : 'Parent';
  if (style === 'short') return L(`🎂 *Happy Birthday, ${fn}!* 🎉`, adult ? 'Wishing you strength, speed and a year full of wins! 🏅' : `Dear ${mr}, we wish your champion a year full of wins and smiles! 🏅`, `— *${club}*`);
  if (style === 'festive') return L('🎈🎊🎂 *Many Happy Returns of the Day!* 🎂🎊🎈', '', adult ? null : `Dear ${mr},`, `To our star athlete *${athlete}* ✨`, `May every day of this ${ordinal(turning)} year bring a new personal best! 🥇`, '', `Thank you for being part of the *${club}* family. ❤️`, 'Keep dreaming big, keep playing hard! 🔥');
  return L('🏆🎂 *HAPPY BIRTHDAY* 🎂🏆', LINE, `⭐ *${athlete}* ⭐`, `turns *${turning}* today! 🎉`, '', adult ? `Dear ${fn},` : `Dear ${mr},`,
    adult ? `Team *${club}* wishes you a day full of joy, a year full of goals, wins and endless smiles! 🥳` : `Team *${club}* wishes your ${turning < 13 ? 'little ' : ''}champion a day full of joy, a year full of goals, wins and endless smiles! 🥳`,
    '', '_Keep shining, keep playing, keep winning!_ 💪', LINE, 'With warm wishes,', `*${club}* 🏅`);
}
