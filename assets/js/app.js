const slides = Array.from(document.querySelectorAll('.slide'));
  const progressTrack = document.getElementById('progress-track');
  const pageCounter = document.getElementById('page-counter');
  const headerTag = document.getElementById('header-tag');
  const currentChapterBtn = document.getElementById('current-chapter-btn');
  const tocList = document.getElementById('toc-list');
  const tocDrawer = document.getElementById('toc-drawer');
  const viewport = document.getElementById('slide-viewport');
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');

  let activeIdx = 0;

  // 建立進度條與目錄按鈕
  slides.forEach((slide, i) => {
    const label = slide.getAttribute('data-label') || `第 ${i + 1} 頁`;

    const seg = document.createElement('div');
    seg.className = 'h-1 rounded-full cursor-pointer transition-all duration-300 bg-slate-700';
    seg.onclick = () => goToSlide(i);
    progressTrack.appendChild(seg);

    const item = document.createElement('button');
    item.className = 'w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition border border-stone-100 hover:bg-stone-50';
    item.innerHTML = `<span><strong class="text-[#C84B31] mr-2">${String(i + 1).padStart(2, '0')}</strong>${label}</span><span class="text-slate-400">→</span>`;
    item.onclick = () => {
      goToSlide(i);
      toggleToc(false);
    };
    tocList.appendChild(item);
  });


  // 圖片預載策略：優先載入目前頁，再預熱下一頁；背景最多 3 張並行，避免一次塞滿頻寬。
  const warmedImages = new Set();
  let preloadQueue = [];
  let preloadBusy = 0;
  const PRELOAD_CONCURRENCY = 3;

  function queueImagePreload(img) {
    const url = img.currentSrc || img.src;
    if (!url || warmedImages.has(url)) return;
    warmedImages.add(url);
    preloadQueue.push(url);
    pumpImagePreload();
  }

  function pumpImagePreload() {
    while (preloadBusy < PRELOAD_CONCURRENCY && preloadQueue.length) {
      const url = preloadQueue.shift();
      preloadBusy++;
      const probe = new Image();
      probe.decoding = 'async';
      probe.onload = probe.onerror = () => {
        preloadBusy--;
        pumpImagePreload();
      };
      probe.src = url;
    }
  }

  function warmSlideImages(index, priority = false) {
    const slide = slides[index];
    if (!slide) return;
    const imgs = Array.from(slide.querySelectorAll('.photo-gallery img'));
    imgs.forEach((img, n) => {
      if (img.complete && img.naturalWidth > 0) img.classList.add('is-loaded');
      if (priority && n < 2) img.loading = 'eager';
      queueImagePreload(img);
    });
  }

  function warmNearbySlides() {
    // 先載目前頁，再預熱下一頁；回上一頁時也保留前一頁快取。
    warmSlideImages(activeIdx, true);
    if (activeIdx + 1 < slides.length) warmSlideImages(activeIdx + 1, false);
    if (activeIdx - 1 >= 0) warmSlideImages(activeIdx - 1, false);
  }

  function renderSlide() {
    slides.forEach((s, i) => s.classList.toggle('active', i === activeIdx));

    Array.from(progressTrack.children).forEach((seg, i) => {
      seg.className = 'h-1 rounded-full cursor-pointer transition-all duration-300 ' +
        (i <= activeIdx ? 'bg-amber-400' : 'bg-slate-600');
    });

    const label = slides[activeIdx].getAttribute('data-label');
    pageCounter.textContent = `${activeIdx + 1}/${slides.length}`;
    headerTag.textContent = label;
    currentChapterBtn.textContent = `${activeIdx + 1}. ${label}`;

    btnPrev.disabled = activeIdx === 0;
    btnNext.disabled = activeIdx === slides.length - 1;
    viewport.scrollTop = 0;
    warmNearbySlides();
    if (activeIdx === 1 || activeIdx === 9) syncFromCloud(false);
  }

  function stepSlide(delta) {
    const target = activeIdx + delta;
    if (target >= 0 && target < slides.length) {
      activeIdx = target;
      renderSlide();
    }
  }

  function goToSlide(idx) {
    if (idx >= 0 && idx < slides.length) {
      activeIdx = idx;
      renderSlide();
    }
  }

  function toggleToc(open) {
    tocDrawer.classList.toggle('closed', !open);
  }

  // AEON 永旺夢樂城宮崎 1F/2F 樓層切換
  function switchAeonFloor(floor) {
    const f1 = document.getElementById('aeon-floor-1');
    const f2 = document.getElementById('aeon-floor-2');
    const b1 = document.getElementById('btn-f1');
    const b2 = document.getElementById('btn-f2');
    if (floor === 1) {
      f1.classList.remove('hidden');
      f2.classList.add('hidden');
      b1.classList.add('active');
      b2.classList.remove('active');
    } else {
      f1.classList.add('hidden');
      f2.classList.remove('hidden');
      b1.classList.remove('active');
      b2.classList.add('active');
    }
  }

  // 圖片載入失敗備援
  function handleImgError(imgEl) {
    imgEl.style.display = 'none';
    const fallback = imgEl.nextElementSibling;
    if (fallback && fallback.classList.contains('photo-fallback')) {
      fallback.style.display = 'flex';
    }
  }

// 手機觸控左右滑動換頁
  let touchStartX = 0;
  let touchStartY = 0;

  viewport.addEventListener('touchstart', e => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  viewport.addEventListener('touchend', e => {
    const dx = touchStartX - e.changedTouches[0].screenX;
    const dy = touchStartY - e.changedTouches[0].screenY;
    if (e.target.closest('button, input, textarea, select, label, a, .photo-gallery, #photo-lightbox')) return;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      if (dx > 0) stepSlide(1);
      else stepSlide(-1);
    }
  }, { passive: true });


  // 景點照片相簿：支援點擊放大、左右切換與鍵盤操作
  let lightboxItems = [];
  let lightboxIndex = 0;

  async function galleryImageError(img) {
    // 第一個檔名失效時，改用 Wikimedia Commons 即時搜尋同一景點的可用照片
    if (img.dataset.retried !== '1') {
      img.dataset.retried = '1';
      const query = img.dataset.search || img.alt || 'Kyushu Japan';
      try {
        const api = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search'
          + '&gsrsearch=' + encodeURIComponent(query + ' filetype:bitmap')
          + '&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url&iiurlwidth=1000'
          + '&format=json&origin=*';
        const response = await fetch(api, { mode: 'cors' });
        if (!response.ok) throw new Error('Commons API unavailable');
        const data = await response.json();
        const pages = Object.values(data.query?.pages || {});
        const candidate = pages.find(p => p.imageinfo?.[0]?.thumburl || p.imageinfo?.[0]?.url);
        const nextUrl = candidate?.imageinfo?.[0]?.thumburl || candidate?.imageinfo?.[0]?.url;
        if (nextUrl) {
          img.onload = () => { img.style.display = 'block'; img.classList.add('is-loaded'); };
          img.onerror = () => showGalleryFallback(img);
          img.src = nextUrl;
          return;
        }
      } catch (e) { /* 網路或跨域不可用時使用下方備援 */ }
    }
    showGalleryFallback(img);
  }

  function showGalleryFallback(img) {
    img.style.display = 'none';
    const fallback = img.parentElement.querySelector('.gallery-fallback');
    if (fallback) {
      fallback.style.display = 'flex';
      fallback.textContent = '景點照片暫不可用｜點擊查看景點資訊';
    }
  }

  function openPhotoGallery(card) {
    const gallery = card.closest('.photo-gallery');
    if (!gallery) return;
    lightboxItems = Array.from(gallery.querySelectorAll('.gallery-card')).map(el => ({
      src: el.querySelector('img')?.src || '',
      alt: el.querySelector('img')?.alt || '',
      caption: el.querySelector('.gallery-caption')?.innerText || ''
    })).filter(x => x.src);
    lightboxIndex = Math.max(0, Array.from(gallery.querySelectorAll('.gallery-card')).indexOf(card));
    showLightboxPhoto();
  }

  function openPhotoFromImage(img) {
    const galleryCard = img.closest('.gallery-card');
    if (galleryCard) { openPhotoGallery(galleryCard); return; }
    const slide = img.closest('.slide');
    const imgs = Array.from((slide || document).querySelectorAll('.photo-box img')).filter(x => x.src && x.style.display !== 'none');
    lightboxItems = imgs.map(x => ({src:x.src, alt:x.alt, caption:x.alt}));
    lightboxIndex = Math.max(0, imgs.indexOf(img));
    showLightboxPhoto();
  }

  function showLightboxPhoto() {
    if (!lightboxItems.length) return;
    const item = lightboxItems[lightboxIndex];
    document.getElementById('lb-image').src = item.src;
    document.getElementById('lb-image').alt = item.alt;
    document.getElementById('lb-caption').textContent = `${item.caption}　(${lightboxIndex + 1}/${lightboxItems.length})`;
    document.getElementById('photo-lightbox').classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function changeLightboxPhoto(delta) {
    if (!lightboxItems.length) return;
    lightboxIndex = (lightboxIndex + delta + lightboxItems.length) % lightboxItems.length;
    showLightboxPhoto();
  }

  function closePhotoLightbox() {
    document.getElementById('photo-lightbox').classList.remove('open');
    document.getElementById('lb-image').src = '';
    document.body.style.overflow = '';
  }

  document.addEventListener('keydown', e => {
    if (!document.getElementById('photo-lightbox').classList.contains('open')) return;
    if (e.key === 'Escape') closePhotoLightbox();
    if (e.key === 'ArrowLeft') changeLightboxPhoto(-1);
    if (e.key === 'ArrowRight') changeLightboxPhoto(1);
  });

  // 手機照片瀏覽手勢
  let lightboxTouchX = 0;
  const lightbox = document.getElementById('photo-lightbox');
  lightbox.addEventListener('touchstart', e => { lightboxTouchX = e.changedTouches[0].screenX; }, {passive:true});
  lightbox.addEventListener('touchend', e => {
    const dx = lightboxTouchX - e.changedTouches[0].screenX;
    if (Math.abs(dx) > 45) changeLightboxPhoto(dx > 0 ? 1 : -1);
  }, {passive:true});


  loadChecks();
  renderSlide();
  syncFromCloud(true);

  // 共用狀態背景更新：每 20 秒檢查一次；切回前景時立即同步。
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) syncFromCloud(false);
  }, 20000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) syncFromCloud(true);
  });

  // 初次開啟先暖機封面附近頁面，後續由 renderSlide 接手。
  requestAnimationFrame(() => warmNearbySlides());

(() => {
  const SW_URL = './service-worker.js';
  const CACHE_NAME = 'kyushu-travel-v6';
  const $ = id => document.getElementById(id);
  const btn = $('kyushu-download-all'), installBtn = $('kyushu-install');
  const bar = $('kyushu-progress'), pct = $('kyushu-progress-pct'), label = $('kyushu-progress-text');
  const panel = $('kyushu-pwa-tools'), toggle = $('kyushu-tools-toggle');
  const shortPct = $('kyushu-tools-short-pct');
  let deferredInstall = null, collapseTimer = null;
  const setPanel = open => {
    panel.classList.toggle('open',open);
    toggle.setAttribute('aria-expanded',String(open));
  };
  toggle.addEventListener('click',()=>setPanel(!panel.classList.contains('open')));
  $('kyushu-tools-close').addEventListener('click',()=>setPanel(false));
  const setProgress = (done,total,msg) => {
    const percent = total ? Math.round(done/total*100) : 0;
    bar.style.width = percent + '%'; pct.textContent = percent + '%';
    shortPct.textContent = percent + '%';
    label.textContent = msg || (done + ' / ' + total + ' 項資源已快取');
  };
  const applyFontScale = scale => {
    const value=Math.max(.9,Math.min(1.25,scale));
    const root=document.documentElement.style;
    root.setProperty('--reader-scale',String(value));
    const px=(n)=>((n*value).toFixed(2)+'px');
    root.setProperty('--reader-body-min',px(18)); root.setProperty('--reader-body-fluid',(4.6*value).toFixed(3)+'vw'); root.setProperty('--reader-body-max',px(20));
    root.setProperty('--reader-h2-min',px(24)); root.setProperty('--reader-h2-fluid',(6.2*value).toFixed(3)+'vw'); root.setProperty('--reader-h2-max',px(29));
    root.setProperty('--reader-h3-min',px(20)); root.setProperty('--reader-h3-fluid',(5.3*value).toFixed(3)+'vw'); root.setProperty('--reader-h3-max',px(23));
    root.setProperty('--reader-table-min',px(16)); root.setProperty('--reader-table-fluid',(4.2*value).toFixed(3)+'vw'); root.setProperty('--reader-table-max',px(18));
    root.setProperty('--reader-note-size',px(16)); root.setProperty('--reader-caption-size',px(16));
    $('kyushu-font-value').textContent=Math.round(value*100)+'%';
    try { localStorage.setItem('kyushu-reader-scale',String(value)); } catch(e) {}
  };
  let currentScale=1;
  try { currentScale=Number(localStorage.getItem('kyushu-reader-scale'))||1; } catch(e) {}
  applyFontScale(currentScale);
  $('kyushu-font-down').addEventListener('click',()=>applyFontScale(currentScale=Math.max(.9,Math.round((currentScale-.05)*100)/100)));
  $('kyushu-font-up').addEventListener('click',()=>applyFontScale(currentScale=Math.min(1.25,Math.round((currentScale+.05)*100)/100)));
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register(SW_URL).catch(err => {
      label.textContent = '離線功能註冊失敗：' + err.message;
    }));
  } else {
    label.textContent = '請透過 HTTPS 網址開啟以使用離線功能';
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); deferredInstall = event; installBtn.textContent = '安裝旅遊手冊';
  });
  installBtn.addEventListener('click', async () => {
    if (deferredInstall) {
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      installBtn.textContent = '加入主畫面';
    } else if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      alert('請使用 Safari 開啟本網站，點選「分享」→「加入主畫面」。');
    } else if (window.matchMedia('(display-mode: standalone)').matches) {
      alert('九州旅遊手冊已安裝在主畫面。');
    } else {
      alert('若瀏覽器支援安裝，請從瀏覽器選單選擇「安裝應用程式」或「加到主畫面」。');
    }
  });
  async function downloadOne(cache,url) {
    const response = await fetch(url,{cache:'reload'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    await cache.put(url,response.clone());
  }
  btn.addEventListener('click', async () => {
    if (!('caches' in window)) { label.textContent='此瀏覽器不支援離線快取'; return; }
    btn.disabled = true; btn.textContent = '正在下載…';
    setPanel(true);
    if(collapseTimer) clearTimeout(collapseTimer);
    try {
      const cache = await caches.open(CACHE_NAME);
      const urls = [...new Set([...document.images].map(img => img.currentSrc || img.src)
        .filter(url => url && new URL(url,location.href).origin === location.origin))];
      const core = ['./','./index.html','./manifest.webmanifest','./offline.html','./assets/icon.svg','./assets/icon-192.png','./assets/icon-512.png','./assets/vendor/tailwindcss.js','./assets/css/styles.css','./assets/js/sync.js','./assets/js/app.js'].map(x=>new URL(x,location.href).href);
      const all = [...new Set([...core,...urls])];
      let done=0, failed=0, cursor=0;
      setProgress(0,all.length,'準備下載離線資源…');
      async function worker(){
        while(cursor<all.length){
          const url=all[cursor++];
          try { await downloadOne(cache,url); } catch(e) { failed++; }
          done++; setProgress(done,all.length,failed ? ('已處理 ' + done + ' 項，失敗 ' + failed + ' 項') : ('已下載 ' + done + ' / ' + all.length + ' 項'));
        }
      }
      await Promise.all(Array.from({length:3},worker));
      const photoCount = urls.length;
      label.textContent = failed ? ('完成，但有 ' + failed + ' 項無法下載；請保持網路再試') : ('完成！' + photoCount + ' 張照片與離線頁面已存入瀏覽器快取');
      btn.textContent = failed ? '重新下載失敗項目' : '離線資料已備妥';
      collapseTimer=setTimeout(()=>setPanel(false),2200);
    } catch(err) {
      label.textContent = '下載失敗：' + err.message;
      btn.textContent = '重新下載全部行程';
    } finally { btn.disabled = false; }
  });
  if (navigator.onLine) {
    caches.open(CACHE_NAME).then(cache => cache.match(new URL('./index.html',location.href).href))
      .then(hit => { if(hit && bar.style.width==='0%') label.textContent='離線快取已存在；可按「下載全部行程與照片」更新'; })
      .catch(()=>{});
  }
})();
