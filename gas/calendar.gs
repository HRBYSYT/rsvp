/**
 * iPhone カレンダー追加用の .ics 配信（Google Apps Script のウェブアプリ）
 *
 * iPhone の Safari は、ページ内で作った予定データを開けず、
 * インターネット上の本物の .ics ファイル（種類: text/calendar）しか開けない。
 * GitHub Pages では動的なファイルを作れないため、無料の Google Apps Script で配信する。
 *
 * 使い方: https://ウェブアプリのURL?id=イベントID&page=出欠ページのURL
 * Firestore からイベント情報を読み取り（公開されている情報のみ）、.ics として返す。
 *
 * 設定方法は README.md の「iPhone カレンダー追加の設定」を参照。
 */

const PROJECT_ID = 'rsvp-d9e66';

function doGet(e) {
  const params = (e && e.parameter) || {};
  const id = String(params.id || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!id) return textOutput_('イベントIDがありません。');

  // 出欠ページのURL（説明欄に載せる）。https 以外は使わない
  const page = /^https:\/\/[^\s"<>]+$/.test(params.page || '') ? params.page : '';

  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID +
    '/databases/(default)/documents/events/' + encodeURIComponent(id);
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return textOutput_('イベントが見つかりません。');

  const fields = JSON.parse(res.getContentText()).fields || {};
  const str = (key) => (fields[key] && fields[key].stringValue) || '';
  const ev = {
    name: str('name'), date: str('date'), startTime: str('startTime'), endTime: str('endTime'),
    fee: str('fee'), location: str('location'), address: str('address'),
    shopUrl: str('shopUrl'), description: str('description'),
  };

  const ics = buildIcs_(ev, id, page);
  if (!ics) return textOutput_('日にちが未定のため、カレンダーに追加できません。');

  return ContentService.createTextOutput(ics).setMimeType(ContentService.MimeType.ICAL);
}

function textOutput_(message) {
  return ContentService.createTextOutput(message).setMimeType(ContentService.MimeType.TEXT);
}

// ---- 以下、アプリ側（js/share.js）と同じ内容 ----

const DAY_MS = 24 * 60 * 60 * 1000;

function jstDate_(dateStr, time) {
  return new Date(dateStr + 'T' + (time || '00:00') + ':00+09:00');
}

function toUtcStamp_(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function nextDayYmd_(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

function getEventTimes_(ev) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return null;
  if (!ev.startTime) {
    return { allDay: true, start: ev.date.replace(/-/g, ''), end: nextDayYmd_(ev.date) };
  }
  const start = jstDate_(ev.date, ev.startTime);
  let end = ev.endTime ? jstDate_(ev.date, ev.endTime) : new Date(start.getTime() + 2 * 60 * 60 * 1000);
  if (end <= start) end = new Date(end.getTime() + DAY_MS);
  return { allDay: false, start: toUtcStamp_(start), end: toUtcStamp_(end) };
}

function icsEscape_(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function utf8Length_(ch) {
  const c = ch.codePointAt(0);
  return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
}

function foldLine_(line) {
  const out = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const b = utf8Length_(ch);
    if (bytes + b > 75) {
      out.push(current);
      current = ' ';
      bytes = 1;
    }
    current += ch;
    bytes += b;
  }
  out.push(current);
  return out.join('\r\n');
}

function buildIcs_(ev, eventId, page) {
  const t = getEventTimes_(ev);
  if (!t) return null;

  const details = [];
  if (ev.fee) details.push('参加費: ' + ev.fee);
  if (ev.shopUrl) details.push('お店: ' + ev.shopUrl);
  if (page) details.push('出欠ページ: ' + page);
  if (ev.description) details.push('', ev.description.slice(0, 1000));
  const location = [ev.location, ev.address].filter(Boolean).join(' ');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//rsvp//JA',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:' + eventId + '@rsvp',
    'DTSTAMP:' + toUtcStamp_(new Date()),
    t.allDay ? 'DTSTART;VALUE=DATE:' + t.start : 'DTSTART:' + t.start,
    t.allDay ? 'DTEND;VALUE=DATE:' + t.end : 'DTEND:' + t.end,
    'SUMMARY:' + icsEscape_(ev.name),
  ];
  if (location) lines.push('LOCATION:' + icsEscape_(location));
  lines.push('DESCRIPTION:' + icsEscape_(details.join('\n')));
  if (page) lines.push('URL:' + page);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(foldLine_).join('\r\n') + '\r\n';
}
