'use strict';
/**
 * 解析结果构造：把抖音接口返回的 aweme 对象拍平成应用使用的结构。
 * 画质候选选择逻辑移植自 server/data.php（等价于客户端 DouyinVideoDownloadResolver）。
 */

// ==================== 画质候选 ====================

function parseResolutionHeight(source) {
  if (!source || typeof source !== 'object') return null;
  const texts = [source.gear_name, source.quality_desc, source.ratio].filter((v) => typeof v === 'string');
  for (const text of texts) {
    const m = text.match(/(?<!\d)(2160|1440|1280|1080|960|720|540|480|360)(?:p)?(?!\d)/);
    if (m) return Number(m[1]);
  }
  return null;
}

function parseUrlRatioHeight(url) {
  const m = String(url).match(/[?&]ratio=([^&]+)/i);
  if (!m) return null;
  if (m[1].toLowerCase() === 'default') return null;
  const h = m[1].match(/(?<!\d)(2160|1440|1280|1080|960|720|540|480|360)(?:p)?(?!\d)/);
  return h ? Number(h[1]) : null;
}

const isDirectMediaUrl = (url) => !String(url).includes('/aweme/v1/play/');

function buildOriginalPlayEndpointUrl(videoId, ratio) {
  const r = ratio && ratio !== '' ? ratio : 'default';
  return (
    'https://www.iesdouyin.com/aweme/v1/play/' +
    `?video_id=${encodeURIComponent(videoId)}&ratio=${encodeURIComponent(r)}&line=0` +
    '&is_play_url=1&watermark=0&source=PackSourceEnum_PUBLISH'
  );
}

function collectAddressCandidates(container, address, sourcePriority, fallbackBitRate, candidates) {
  if (!address || typeof address !== 'object') return;
  const urls = (Array.isArray(address.url_list) ? address.url_list : [])
    .filter((u) => typeof u === 'string' && u !== '')
    .slice()
    .sort((a, b) => {
      const aDirect = isDirectMediaUrl(a) ? 0 : 1;
      const bDirect = isDirectMediaUrl(b) ? 0 : 1;
      if (aDirect !== bDirect) return aDirect - bDirect;
      const aNoWm = String(a).includes('watermark=0') ? 0 : 1;
      const bNoWm = String(b).includes('watermark=0') ? 0 : 1;
      return aNoWm - bNoWm;
    });
  if (!urls.length) return;

  const width = address.width != null ? Number(address.width) : container?.width != null ? Number(container.width) : 0;
  let fallbackHeight =
    address.height != null ? Number(address.height)
      : container?.height != null ? Number(container.height)
        : parseResolutionHeight(container) ?? parseResolutionHeight(address) ?? 0;
  const bitRate = address.bit_rate != null ? Number(address.bit_rate)
    : container?.bit_rate != null ? Number(container.bit_rate) : fallbackBitRate;
  const dataSize = address.data_size != null ? Number(address.data_size)
    : container?.data_size != null ? Number(container.data_size) : 0;
  const qualityType = container?.quality_type != null ? Number(container.quality_type)
    : address.quality_type != null ? Number(address.quality_type) : 0;

  urls.forEach((url, index) => {
    let height = parseUrlRatioHeight(url);
    if (height == null) height = fallbackHeight;
    const normalizedWidth = width > 0 ? width : height > 0 ? Math.floor((height * 16) / 9) : 0;
    candidates.push({
      url,
      width: normalizedWidth,
      height,
      bitRate,
      dataSize,
      qualityType,
      sourcePriority: sourcePriority - index,
      directUrl: isDirectMediaUrl(url),
    });
  });
}

function addOriginalPlayEndpointCandidate(uri, width, height, bitRate, dataSize, qualityType, ratio, sourcePriority, candidates) {
  if (!uri || typeof uri !== 'string') return;
  if (uri.startsWith('http')) return;
  if (uri.includes('mp3')) return;
  const normalizedHeight = Math.max(0, Math.floor(Number(height) || 0));
  const normalizedWidth = width > 0 ? Math.floor(Number(width))
    : normalizedHeight > 0 ? Math.floor((normalizedHeight * 16) / 9) : 0;
  candidates.push({
    url: buildOriginalPlayEndpointUrl(uri, ratio),
    width: normalizedWidth,
    height: normalizedHeight,
    bitRate,
    dataSize,
    qualityType,
    sourcePriority,
    directUrl: false,
  });
}

function collectVideoCandidates(item) {
  const video = item?.video;
  if (!video || typeof video !== 'object') return [];
  const candidates = [];

  const videoHeight = video.height != null ? Number(video.height) : parseResolutionHeight(video) || 0;
  const videoWidth = video.width != null ? Number(video.width) : videoHeight > 0 ? Math.floor((videoHeight * 16) / 9) : 0;
  const videoDataSize = video.data_size != null ? Number(video.data_size) : 0;
  const videoQualityType = video.quality_type != null ? Number(video.quality_type) : 0;

  addOriginalPlayEndpointCandidate(video.play_addr?.uri, videoWidth, videoHeight, 0, videoDataSize, videoQualityType, null, 2600, candidates);
  addOriginalPlayEndpointCandidate(video.vid, videoWidth, videoHeight, 0, videoDataSize, videoQualityType, null, 2550, candidates);
  addOriginalPlayEndpointCandidate(video.download_addr?.uri, videoWidth, videoHeight, 0, videoDataSize, videoQualityType, null, 2500, candidates);

  if (Array.isArray(video.bit_rate)) {
    video.bit_rate.forEach((entry, index) => {
      if (!entry || typeof entry !== 'object') return;
      const playAddr = entry.play_addr && typeof entry.play_addr === 'object' ? entry.play_addr : null;
      let entryHeight = 0;
      if (playAddr?.height != null) entryHeight = Number(playAddr.height);
      else if (entry.height != null) entryHeight = Number(entry.height);
      else if (parseResolutionHeight(entry) != null) entryHeight = parseResolutionHeight(entry);
      else if (playAddr && parseResolutionHeight(playAddr) != null) entryHeight = parseResolutionHeight(playAddr);
      else entryHeight = videoHeight;
      let entryWidth = 0;
      if (playAddr?.width != null) entryWidth = Number(playAddr.width);
      else if (entry.width != null) entryWidth = Number(entry.width);
      else if (entryHeight > 0) entryWidth = Math.floor((entryHeight * 16) / 9);
      else entryWidth = videoWidth;
      const entryBitRate = entry.bit_rate != null ? Number(entry.bit_rate) : 0;
      const entryDataSize = playAddr?.data_size != null ? Number(playAddr.data_size)
        : entry.data_size != null ? Number(entry.data_size) : 0;
      const entryQualityType = entry.quality_type != null ? Number(entry.quality_type)
        : playAddr?.quality_type != null ? Number(playAddr.quality_type) : 0;
      const ratio = entryHeight > 0 ? `${entryHeight}p` : null;

      addOriginalPlayEndpointCandidate(entry.play_addr?.uri, entryWidth, entryHeight, entryBitRate, entryDataSize, entryQualityType, ratio, 3600 - index, candidates);
      addOriginalPlayEndpointCandidate(entry.play_addr_h264?.uri, entryWidth, entryHeight, entryBitRate, entryDataSize, entryQualityType, ratio, 3500 - index, candidates);
      addOriginalPlayEndpointCandidate(entry.play_addr_265?.uri, entryWidth, entryHeight, entryBitRate, entryDataSize, entryQualityType, ratio, 3450 - index, candidates);
      addOriginalPlayEndpointCandidate(entry.download_addr?.uri, entryWidth, entryHeight, entryBitRate, entryDataSize, entryQualityType, ratio, 3400 - index, candidates);
    });
  }

  collectAddressCandidates(video, video.play_addr_265, 2500, 0, candidates);
  collectAddressCandidates(video, video.play_addr_h264, 2400, 0, candidates);
  collectAddressCandidates(video, video.play_addr, 2000, 0, candidates);
  collectAddressCandidates(video, video.download_addr, 1000, 0, candidates);
  for (const key of Object.keys(video)) {
    if (/^(play_addr|download_addr|play_api)/i.test(key)) {
      collectAddressCandidates(video, video[key], 1800, 0, candidates);
    }
  }

  const seen = new Set();
  return candidates.filter((c) => {
    if (!c.url || seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
}

function pickHighestCandidate(candidates) {
  let best = null;
  for (const c of candidates) {
    if (!best) { best = c; continue; }
    if (c.height !== best.height) { if (c.height > best.height) best = c; continue; }
    if (c.width !== best.width) { if (c.width > best.width) best = c; continue; }
    const pA = c.height * c.width;
    const pB = best.height * best.width;
    if (pA !== pB) { if (pA > pB) best = c; continue; }
    if (c.bitRate !== best.bitRate) { if (c.bitRate > best.bitRate) best = c; continue; }
    if (c.dataSize !== best.dataSize) { if (c.dataSize > best.dataSize) best = c; continue; }
    if (c.qualityType !== best.qualityType) { if (c.qualityType > best.qualityType) best = c; continue; }
    const cDirect = c.directUrl ? 1 : 0;
    const bDirect = best.directUrl ? 1 : 0;
    if (cDirect !== bDirect) { if (cDirect > bDirect) best = c; continue; }
    if (c.sourcePriority > best.sourcePriority) best = c;
  }
  return best;
}

// ==================== 实况照片 ====================

function toPlayUrl(uri) {
  if (!uri) return null;
  const s = String(uri);
  if (s.startsWith('http')) return s;
  if (s.includes('mp3')) return s;
  return `http://www.iesdouyin.com/aweme/v1/play/?video_id=${s}&ratio=1080p&line=0`;
}

function extractLivePhotoUrl(img) {
  if (!img || typeof img !== 'object') return null;
  const video = img.video && typeof img.video === 'object' ? img.video : null;
  if (video) {
    if (video.play_addr?.uri) return toPlayUrl(video.play_addr.uri);
    for (const key of ['play_addr_h264', 'play_addr', 'play_addr_lowbr', 'download_addr']) {
      if (video[key]?.url_list?.[0]) return video[key].url_list[0];
      if (video[key]?.uri) return toPlayUrl(video[key].uri);
    }
  }
  if (img.video_play_addr?.uri) return toPlayUrl(img.video_play_addr.uri);
  return null;
}

function collectGallery(item) {
  const sources =
    (Array.isArray(item.image_post_info?.images) && item.image_post_info.images) ||
    (Array.isArray(item.image_list) && item.image_list) ||
    (Array.isArray(item.images) && item.images) ||
    (Array.isArray(item.image_infos) && item.image_infos) ||
    (Array.isArray(item.original_images) && item.original_images) ||
    [];
  const gallery = [];
  let idx = 0;
  for (const img of sources) {
    if (!img || typeof img !== 'object') continue;
    const imageUrl = img.url_list?.[0] || img.download_url_list?.[0] || null;
    const livePhoto = extractLivePhotoUrl(img);
    if (!imageUrl && !livePhoto) continue;
    gallery.push({ index: idx, image_url: imageUrl, live_photo_raw_url: livePhoto, has_live_photo: !!livePhoto });
    idx++;
  }
  return gallery;
}

// ==================== 结果构造 ====================

/** 把 aweme_detail 构造成应用结果对象 */
function buildResult(item, ctx = {}) {
  const author = item.author?.nickname || '未知作者';
  const title = item.desc || '无标题';
  const awemeId = item.aweme_id || ctx.videoId || '';
  const timestamp = Number(item.create_time) || Math.floor(Date.now() / 1000);
  const gallery = collectGallery(item);
  const type = gallery.length ? 'image' : 'video';

  const cover =
    item.video?.cover?.url_list?.[0] ||
    item.video?.origin_cover?.url_list?.[0] ||
    gallery[0]?.image_url ||
    null;

  const defaultUri = item.video?.play_addr?.uri || item.video?.bit_rate?.[0]?.play_addr?.uri || null;
  let originalUri = item.video?.download_addr?.uri || item.video?.download_addr?.url_list?.[0] || null;
  if (!originalUri) originalUri = defaultUri;

  const best = pickHighestCandidate(collectVideoCandidates(item));
  const highestPlay = best?.url || originalUri || defaultUri;

  const buildPlay = (uri, ratio) => {
    if (!uri) return null;
    if (String(uri).includes('mp3')) return uri;
    if (String(uri).startsWith('http')) return uri;
    return `http://www.iesdouyin.com/aweme/v1/play/?video_id=${uri}&ratio=${ratio}&line=0`;
  };

  const playDefault = buildPlay(defaultUri, '1080p') || item.video?.play_addr?.url_list?.[0] || null;
  const playOriginal = buildPlay(originalUri, 'default') || item.video?.download_addr?.url_list?.[0] || null;
  const playHighest = highestPlay ? buildPlay(highestPlay, 'default') : null;

  return {
    success: true,
    author,
    authorUid: item.author?.uid || null,
    authorSecUid: item.author?.sec_uid || null,
    title,
    videoId: awemeId,
    type,
    playDefault,
    playOriginal,
    playHighest,
    playUrl: playHighest || playOriginal || playDefault,
    cover,
    images: type === 'image' ? gallery.map((g) => g.image_url) : null,
    galleryMedia: gallery,
    duration: item.video?.duration ? Number(item.video.duration) / 1000 : 0,
    timestamp,
    resolvedUrl: ctx.resolvedUrl || '',
    inputUrl: ctx.input || '',
    stats: {
      digg: item.statistics?.digg_count ?? null,
      comment: item.statistics?.comment_count ?? null,
      share: item.statistics?.share_count ?? null,
    },
  };
}

/** 作者列表里的单个 aweme → 精简条目 */
function mapAuthorItem(aw) {
  const gallery = collectGallery(aw);
  let rawPlay = null;
  const uri = aw.video?.play_addr?.uri;
  if (uri) {
    rawPlay = String(uri).includes('mp3') ? uri : `http://www.iesdouyin.com/aweme/v1/play/?video_id=${uri}&ratio=1080p&line=0`;
  } else if (aw.video?.play_addr?.url_list?.[0]) {
    rawPlay = aw.video.play_addr.url_list[0];
  } else if (aw.video?.bit_rate?.[0]?.play_addr?.uri) {
    rawPlay = `http://www.iesdouyin.com/aweme/v1/play/?video_id=${aw.video.bit_rate[0].play_addr.uri}&ratio=1080p&line=0`;
  }
  const best = pickHighestCandidate(collectVideoCandidates(aw));
  return {
    videoId: aw.aweme_id,
    author: aw.author?.nickname || '',
    authorSecUid: aw.author?.sec_uid || '',
    title: aw.desc || '',
    cover: aw.video?.cover?.url_list?.[0] || aw.video?.origin_cover?.url_list?.[0] || gallery[0]?.image_url || null,
    createTime: Number(aw.create_time) || 0,
    type: gallery.length ? 'image' : 'video',
    playDefault: rawPlay,
    playHighest: best?.url || rawPlay,
    images: gallery.map((g) => g.image_url),
    galleryMedia: gallery,
    duration: aw.video?.duration ? Number(aw.video.duration) / 1000 : 0,
    stats: {
      digg: aw.statistics?.digg_count ?? null,
      comment: aw.statistics?.comment_count ?? null,
      share: aw.statistics?.share_count ?? null,
    },
  };
}

module.exports = {
  buildResult,
  mapAuthorItem,
  collectGallery,
  collectVideoCandidates,
  pickHighestCandidate,
  parseResolutionHeight,
  parseUrlRatioHeight,
};
