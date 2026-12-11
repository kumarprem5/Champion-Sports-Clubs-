import { openBulk } from './bulk.js';
import { birthdayMessage, birthdayRecipient } from './whatsapp.js';
import { fdate } from './ui.js';

/** Open the bulk birthday sender for a list from /api/birthdays. */
export function openBirthdays(list, club) {
  return openBulk(list.map((b) => ({
    id: b.id, name: b.name,
    sub: `Turns ${b.turning} · ${b.days_until === 0 ? 'Today' : fdate(b.date) + ' (in ' + b.days_until + ' day' + (b.days_until > 1 ? 's' : '') + ')'} · ${b.turning >= 18 ? 'to the athlete' : 'to father ' + (b.father_name || '')}`,
    phone: birthdayRecipient(b),
    make: ({ lang, style }) => birthdayMessage({ club, athlete: b.name, gender: b.gender, father: b.father_name, turning: b.turning, lang, style }),
  })), { title: 'Birthday wishes', styles: true, intro: 'Tick the birthdays you want to wish, choose a design and language, then send them one after another. Athletes aged 18 and over are wished directly on their own number; younger ones through their father.', csvName: 'birthday-wishes.csv' });
}
