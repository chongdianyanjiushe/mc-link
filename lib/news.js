// Minecraft 官方新闻（来自 Mojang 启动器内容接口，带缓存）
import { getJson } from './http.js';

const NEWS_URL = 'https://launchercontent.mojang.com/v2/news.json';
const BASE = 'https://launchercontent.mojang.com';
const TTL = 15 * 60 * 1000;

let cache = { at: 0, items: [] };

function imageUrl(item) {
  const img = item.playPageImage || item.newsPageImage || item.image;
  if (!img || !img.url) return '';
  return img.url.startsWith('http') ? img.url : BASE + img.url;
}

/** 获取 Minecraft 官方新闻（新的在前） */
export async function getNews(limit = 12) {
  const now = Date.now();
  if (now - cache.at < TTL && cache.items.length) return cache.items.slice(0, limit);
  const data = await getJson(NEWS_URL, { timeout: 25000 });
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const items = entries
    .filter((e) => e && e.title)
    .map((e) => ({
      id: e.id || `${e.title}-${e.date}`,
      title: String(e.title),
      tag: String(e.tag || 'News'),
      category: String(e.category || 'Minecraft'),
      date: String(e.date || ''),
      text: String(e.text || ''),
      imageUrl: imageUrl(e),
      link: String(e.readMoreLink || ''),
      types: Array.isArray(e.newsType) ? e.newsType : [],
    }));
  cache = { at: now, items };
  return items.slice(0, limit);
}

/** 版本更新公告（javaPatchNotes） */
export async function getPatchNotes(limit = 6) {
  const data = await getJson('https://launchercontent.mojang.com/v2/javaPatchNotes.json', { timeout: 25000 });
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  return entries
    .filter((e) => e && e.title)
    .slice(0, limit)
    .map((e) => ({
      id: e.id || e.version,
      version: e.version || '',
      type: e.type || 'release',
      title: String(e.title),
      date: String(e.date || ''),
      text: String(e.shortText || ''),
      imageUrl: e.image && e.image.url ? (e.image.url.startsWith('http') ? e.image.url : BASE + e.image.url) : '',
      contentPath: e.contentPath ? String(e.contentPath) : '',
    }));
}
