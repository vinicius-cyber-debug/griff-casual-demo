import {normalizeWhatsAppPhone} from './checkout.js';

export const defaultInstagram = 'https://www.instagram.com/griff.casual/';

export function getInstagramSetting(settings) {
  const value = settings?.instagram;
  return value === null ? '' : value || defaultInstagram;
}

export function getCheckoutPhone(settings, fallback = '') {
  const phone = Object.hasOwn(settings, 'checkoutWhatsApp') ? settings.checkoutWhatsApp : fallback;
  return normalizeWhatsAppPhone(phone) ? phone.trim() : '';
}

export function normalizeCheckoutSetting(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return '';
  const digits = normalizeWhatsAppPhone(text);
  if (!digits) return null;
  const international = text.startsWith('+');
  if (international && !digits.startsWith('55')) return '+'+digits;
  const hasBrazilPrefix = digits.startsWith('55') && (international || digits.length > 11);
  const national = hasBrazilPrefix ? digits.slice(2) : digits;
  // A Brazilian fixed line has eight local digits; a mobile line begins with nine and has nine digits.
  if (!/^[1-9][1-9](?:[2-5]\d{7}|9\d{8})$/.test(national)) return null;
  return '+55'+national;
}

export function normalizeInstagramProfile(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return '';
  const direct = text.match(/^@?([a-z0-9._]{1,30})$/i);
  let handle = direct?.[1];
  if (!handle) {
    let url;
    try { url = new URL(text); } catch { return null; }
    if (url.protocol !== 'https:' || !['instagram.com','www.instagram.com'].includes(url.hostname) ||
      url.username || url.password || url.port) return null;
    handle = url.pathname.match(/^\/([a-z0-9._]{1,30})\/?$/i)?.[1];
  }
  if (!handle || handle.startsWith('.') || handle.endsWith('.') || handle.includes('..')) return null;
  return 'https://www.instagram.com/'+handle.toLowerCase()+'/';
}

export function storefrontInstagram(raw) {
  const value = getInstagramSetting({instagram:raw});
  const href = normalizeInstagramProfile(value);
  if (href) return {href,label:'@'+new URL(href).pathname.split('/')[1]};
  // Older records can point to a post or reel instead of a profile.
  if (typeof value === 'string' && /^https:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._/]+$/.test(value)) {
    return {href:value,label:'Instagram'};
  }
  return null;
}
