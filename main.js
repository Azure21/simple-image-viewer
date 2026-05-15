"use strict";

const obsidian = require("obsidian");

const SVG = {
  zoomIn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
  zoomOut: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
  save: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  copy: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  finder: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  sidebar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>',
  lightOn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>',
  lightOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
};

const DRAG_THRESHOLD = 5;
const TOP_BAR = 38;

function buildT(app) {
  // Try multiple sources to detect language
  let lang = "en";
  try {
    // Obsidian stores locale in vault config (internal API)
    if (app && app.vault && app.vault.getConfig) {
      lang = app.vault.getConfig("locale") || lang;
    }
  } catch (_) {}
  if (lang === "en") {
    lang = document.documentElement.lang || navigator.language || (navigator.languages && navigator.languages[0]) || "en";
  }
  const zh = lang.startsWith("zh");
  return {
    copied: zh ? "已复制" : "Copied",
    copyFail: zh ? "复制失败" : "Copy failed",
    zoomIn: zh ? "放大" : "Zoom in",
    zoomOut: zh ? "缩小" : "Zoom out",
    sidebar: zh ? "侧栏" : "Sidebar",
    lightMode: zh ? "亮色模式" : "Light mode",
    darkMode: zh ? "暗色模式" : "Dark mode",
    copy: zh ? "复制" : "Copy",
    save: zh ? "保存" : "Save",
    showInFinder: zh ? "在 Finder 中显示" : "Show in Finder",
    close: zh ? "关闭" : "Close",
  };
}

let T = buildT(null); // macOS window title bar height

class ImageViewer {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.overlay = null;
    this.img = null;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.isDragging = false;
    this.didDrag = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.naturalWidth = 0;
    this.naturalHeight = 0;
    this.allImages = [];
    this.currentIndex = -1;
    this.sidebar = null;
    this.sidebarVisible = true;
    this.lightMode = false;
    this._onKeyDown = this.onKeyDown.bind(this);
    this._onWheel = this.onWheel.bind(this);
  }

  // Use Obsidian's official link resolver to find the actual file
  resolveLink(linktext, sourceFile) {
    // Already a full URL
    if (linktext.startsWith("http://") || linktext.startsWith("https://") || linktext.startsWith("data:")) {
      return linktext;
    }
    if (linktext.startsWith("app://") || linktext.startsWith("file://")) {
      return linktext;
    }

    // Strip leading /
    let clean = linktext.startsWith("/") ? linktext.substring(1) : linktext;

    // Use Obsidian's metadataCache to resolve the link (handles wikilinks, relative paths, attachment folder)
    const resolved = this.app.metadataCache.getFirstLinkpathDest(clean, sourceFile);
    if (resolved) {
      return this.app.vault.getResourcePath(resolved);
    }

    // Fallback: try getAbstractFileByPath directly
    const file = this.app.vault.getAbstractFileByPath(clean);
    if (file) {
      return this.app.vault.getResourcePath(file);
    }

    return linktext;
  }

  isImageFile(name) {
    if (!name) return false;
    const ext = name.split(".").pop().toLowerCase();
    return ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif"].includes(ext);
  }

  async collectImages(clickedSrc) {
    const images = [];
    const seen = new Set();

    const file = this.app.workspace.getActiveFile();
    if (!file) return [clickedSrc];

    // Read raw markdown content
    let rawContent = null;
    try {
      rawContent = await this.app.vault.cachedRead(file);
    } catch (e) {
      return [clickedSrc];
    }

    if (!rawContent) return [clickedSrc];

    const addSrc = (ref) => {
      if (!ref) return;
      if (!this.isImageFile(ref)) return;
      const resolved = this.resolveLink(ref, file);
      const key = resolved.split("?")[0].replace(/app:\/\/[^\/]+/g, "");
      if (!seen.has(key)) {
        seen.add(key);
        images.push(resolved);
      }
    };

    // 1. Wikilink images: ![[image.png]] or ![[image.png|200]]
    const wikilinkRegex = /!\[\[([^|\]\n]+?)(?:\|[^\]]*)?\]\]/g;
    let match;
    while ((match = wikilinkRegex.exec(rawContent)) !== null) {
      addSrc(match[1].trim());
    }

    // 2. Markdown images: ![alt](path)
    const mdImgRegex = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    while ((match = mdImgRegex.exec(rawContent)) !== null) {
      addSrc(match[1].trim());
    }

    // Normalize clicked src for matching
    const clickedNorm = clickedSrc.split("?")[0].replace(/app:\/\/[^\/]+/g, "");

    // Find the clicked image in our list, or add it
    let found = false;
    for (const img of images) {
      const imgNorm = img.split("?")[0].replace(/app:\/\/[^\/]+/g, "");
      if (imgNorm === clickedNorm || clickedSrc.includes(imgNorm) || img.includes(clickedNorm)) {
        found = true;
        break;
      }
    }
    if (!found) {
      images.unshift(clickedSrc);
    }

    return images;
  }

  async open(src, clickedEl) {
    if (this.overlay) return;

    this.overlay = document.createElement("div");
    this.overlay.className = "iv-overlay";

    // Restore saved light mode preference
    const saved = await this.plugin.loadData();
    if (saved && saved.lightMode !== undefined) {
      this.lightMode = saved.lightMode;
    }
    if (this.lightMode) {
      this.overlay.classList.add("iv-light");
    }

    this.img = document.createElement("img");
    this.img.className = "iv-main-img";

    const topbar = document.createElement("div");
    topbar.className = "iv-topbar";

    this.topLabel = document.createElement("div");
    this.topLabel.className = "iv-top-label";
    topbar.appendChild(this.topLabel);

    const mainBg = document.createElement("div");
    mainBg.className = "iv-main-bg";

    const toolbar = this.createToolbar();

    this.overlay.appendChild(topbar);
    this.overlay.appendChild(mainBg);
    this.overlay.appendChild(this.img);
    this.overlay.appendChild(toolbar);
    document.body.appendChild(this.overlay);

    // Collect images from note content (async now)
    this.allImages = await this.collectImages(src);
    this.currentIndex = this.allImages.indexOf(src);

    // If exact match not found, try fuzzy match
    if (this.currentIndex < 0) {
      const srcNorm = src.split("?")[0].replace(/app:\/\/[^\/]+/g, "");
      for (let i = 0; i < this.allImages.length; i++) {
        const imgNorm = this.allImages[i].split("?")[0].replace(/app:\/\/[^\/]+/g, "");
        if (imgNorm === srcNorm || this.allImages[i].includes(srcNorm) || src.includes(imgNorm)) {
          this.currentIndex = i;
          break;
        }
      }
    }
    if (this.currentIndex < 0) this.currentIndex = 0;

    this.buildSidebar();
    this.loadImage(this.currentIndex);
    this.bindEvents();
  }

  buildSidebar() {
    if (this.allImages.length <= 1) return;

    this.sidebar = document.createElement("div");
    this.sidebar.className = "iv-sidebar";

    this.thumbItems = [];
    this.thumbImgs = [];

    // Lazy load: only set img src when item scrolls into view
    this.thumbObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const img = entry.target.querySelector("img[data-src]");
          if (img) {
            img.src = img.dataset.src;
            img.removeAttribute("data-src");
          }
          this.thumbObserver.unobserve(entry.target);
        }
      }
    }, { root: this.sidebar, rootMargin: "100px" });

    for (let i = 0; i < this.allImages.length; i++) {
      const item = document.createElement("div");
      item.className = "iv-thumb-item";
      if (i === this.currentIndex) item.classList.add("iv-thumb-active");

      const thumb = document.createElement("img");
      thumb.dataset.src = this.allImages[i]; // defer loading

      const label = document.createElement("span");
      label.className = "iv-thumb-label";
      label.textContent = String(i + 1);

      item.appendChild(thumb);
      item.appendChild(label);

      const idx = i;
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        this.goTo(idx);
      });

      // Stagger animation only for first 20
      if (i < 20) {
        item.style.animation = `iv-slide-in 0.25s ${i * 40}ms both`;
      }

      this.sidebar.appendChild(item);
      this.thumbItems.push(item);
      this.thumbImgs.push(thumb);
      this.thumbObserver.observe(item);
    }

    // Load current image's thumbnail immediately
    if (this.thumbImgs[this.currentIndex]) {
      const cur = this.thumbImgs[this.currentIndex];
      if (cur.dataset.src) {
        cur.src = cur.dataset.src;
        cur.removeAttribute("data-src");
      }
    }

    this.overlay.appendChild(this.sidebar);
  }

  updateSidebarHighlight() {
    if (!this.thumbItems) return;
    for (let i = 0; i < this.thumbItems.length; i++) {
      this.thumbItems[i].classList.toggle("iv-thumb-active", i === this.currentIndex);
    }
    if (this.thumbItems[this.currentIndex]) {
      this.thumbItems[this.currentIndex].scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  loadImage(index) {
    this.currentIndex = index;
    const src = this.allImages[index];
    this.img.src = src;

    // Update filename + counter in topbar
    if (this.topLabel) {
      let name = src.split("/").pop().split("?")[0];
      try { name = decodeURIComponent(name); } catch (_) {}
      name = name.replace(/^app:\/\/[^\/]+\//, "");
      const counter = this.allImages.length > 1 ? `    ${index + 1}/${this.allImages.length}` : "";
      this.topLabel.textContent = name + counter;
    }

    this.img.onload = () => {
      this.naturalWidth = this.img.naturalWidth;
      this.naturalHeight = this.img.naturalHeight;
      requestAnimationFrame(() => this.fitToScreen(this.sidebarVisible));
    };

    if (this.img.complete && this.img.naturalWidth) {
      this.naturalWidth = this.img.naturalWidth;
      this.naturalHeight = this.img.naturalHeight;
      requestAnimationFrame(() => this.fitToScreen(this.sidebarVisible));
    }

    this.updateSidebarHighlight();
  }

  goTo(index) {
    if (index < 0 || index >= this.allImages.length) return;
    if (index === this.currentIndex) return;
    this.loadImage(index);
  }

  goNext() {
    if (this.currentIndex < this.allImages.length - 1) {
      this.goTo(this.currentIndex + 1);
    }
  }

  goPrev() {
    if (this.currentIndex > 0) {
      this.goTo(this.currentIndex - 1);
    }
  }

  toggleSidebar() {
    if (!this.sidebar) return;
    this.sidebarVisible = !this.sidebarVisible;
    if (this.sidebarVisible) {
      this.sidebar.classList.remove("iv-sidebar-hidden");
      // Replay staggered animation
      if (this.thumbItems) {
        this.thumbItems.forEach((item, i) => {
          item.style.animation = "none";
          item.offsetHeight; // force reflow
          item.style.animation = `iv-slide-in 0.25s ${i * 40}ms both`;
        });
      }
    } else {
      this.sidebar.classList.add("iv-sidebar-hidden");
    }
  }

  toggleLight() {
    this.lightMode = !this.lightMode;
    this.overlay.classList.toggle("iv-light", this.lightMode);
    if (this.lightBtn) {
      this.lightBtn.innerHTML = this.lightMode ? SVG.lightOff : SVG.lightOn;
      this.lightBtn.title = this.lightMode ? T.darkMode : T.lightMode;
    }
    if (this.plugin) {
      this.plugin.saveData({ lightMode: this.lightMode });
    }
  }

  createToolbar() {
    const bar = document.createElement("div");
    bar.className = "iv-toolbar";

    const btn = (html, title, action) => {
      const b = document.createElement("button");
      b.innerHTML = html;
      b.title = title;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        action();
      });
      return b;
    };

    this.zoomLabel = document.createElement("span");
    this.zoomLabel.className = "iv-zoom-label";
    this.zoomLabel.textContent = "100%";

    const sep = () => {
      const s = document.createElement("div");
      s.className = "iv-separator";
      return s;
    };

    bar.appendChild(btn(SVG.zoomIn, `${T.zoomIn} (⌘+)`, () => this.zoomBy(1.25)));
    bar.appendChild(btn(SVG.zoomOut, `${T.zoomOut} (⌘-)`, () => this.zoomBy(0.8)));
    bar.appendChild(this.zoomLabel);
    bar.appendChild(sep());
    bar.appendChild(btn(SVG.sidebar, `${T.sidebar} (B)`, () => this.toggleSidebar()));
    this.lightBtn = btn(this.lightMode ? SVG.lightOff : SVG.lightOn, this.lightMode ? T.darkMode : T.lightMode, () => this.toggleLight());
    bar.appendChild(this.lightBtn);
    bar.appendChild(sep());
    bar.appendChild(btn(SVG.copy, `${T.copy} (⌘C)`, () => this.copyImage()));
    bar.appendChild(btn(SVG.save, `${T.save} (⌘S)`, () => this.saveImage()));
    bar.appendChild(btn(SVG.finder, T.showInFinder, () => this.showInFinder()));
    bar.appendChild(sep());
    bar.appendChild(btn(SVG.close, `${T.close} (ESC)`, () => this.close()));

    return bar;
  }

  bindEvents() {
    this.overlay.addEventListener("mousedown", this.onMouseDown.bind(this));
    window.addEventListener("mousemove", this.onMouseMove.bind(this));
    window.addEventListener("mouseup", this.onMouseUp.bind(this));
    this.overlay.addEventListener("dblclick", this.onDblClick.bind(this));
    this.overlay.addEventListener("wheel", this._onWheel, { passive: false });
    window.addEventListener("keydown", this._onKeyDown);
    this.overlay.addEventListener("touchstart", this.onTouchStart.bind(this), { passive: false });
    this.overlay.addEventListener("touchmove", this.onTouchMove.bind(this), { passive: false });
    this.overlay.addEventListener("touchend", this.onTouchEnd.bind(this));
  }

  onMouseDown(e) {
    if (e.target.tagName === "BUTTON" || e.target.closest(".iv-toolbar") || e.target.closest(".iv-sidebar")) return;
    if (e.button !== 0) return;
    this.isDragging = true;
    this.didDrag = false;
    this.clickTarget = e.target;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.dragOffsetX = this.offsetX;
    this.dragOffsetY = this.offsetY;
    this.overlay.classList.add("iv-grabbing");
    this.img.style.pointerEvents = "none";
  }

  onMouseMove(e) {
    if (!this.isDragging) return;
    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;
    if (!this.didDrag && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      this.didDrag = true;
    }
    this.offsetX = this.dragOffsetX + dx;
    this.offsetY = this.dragOffsetY + dy;
    this.updateTransform();
  }

  onMouseUp(e) {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (this.overlay) this.overlay.classList.remove("iv-grabbing");
    if (this.img) this.img.style.pointerEvents = "";
    if (!this.didDrag && !this.justDoubleClicked && this.clickTarget === this.overlay) {
      this.close();
    }
  }

  onTouchStart(e) {
    if (e.target.tagName === "BUTTON" || e.target.closest(".iv-toolbar") || e.target.closest(".iv-sidebar")) return;
    if (e.touches.length === 1) {
      e.preventDefault();
      this.isDragging = true;
      this.didDrag = false;
      this.clickTarget = e.target;
      this.img.style.pointerEvents = "none";
      this.dragStartX = e.touches[0].clientX;
      this.dragStartY = e.touches[0].clientY;
      this.dragOffsetX = this.offsetX;
      this.dragOffsetY = this.offsetY;
    }
  }

  onTouchMove(e) {
    if (!this.isDragging || e.touches.length !== 1) return;
    e.preventDefault();
    const dx = e.touches[0].clientX - this.dragStartX;
    const dy = e.touches[0].clientY - this.dragStartY;
    if (!this.didDrag && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      this.didDrag = true;
    }
    this.offsetX = this.dragOffsetX + dx;
    this.offsetY = this.dragOffsetY + dy;
    this.updateTransform();
  }

  onTouchEnd(e) {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (this.img) this.img.style.pointerEvents = "";
    if (!this.didDrag && !this.justDoubleClicked && this.clickTarget === this.overlay) {
      this.close();
    }
  }

  onDblClick(e) {
    if (e.target.closest(".iv-toolbar") || e.target.closest(".iv-sidebar")) return;
    e.preventDefault();
    this.justDoubleClicked = true;
    this.fitToScreen(this.sidebarVisible);
    setTimeout(() => { this.justDoubleClicked = false; }, 300);
  }

  onWheel(e) {
    e.preventDefault();
    const mouseX = e.clientX;
    const mouseY = e.clientY;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    this.zoomAt(mouseX, mouseY, factor);
  }

  onKeyDown(e) {
    if (e.key === "Escape") {
      this.close();
      return;
    }

    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      this.goNext();
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      this.goPrev();
      return;
    }

    if (e.key === "b" || e.key === "B") {
      if (!e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        this.toggleSidebar();
        return;
      }
    }

    if (e.metaKey || e.ctrlKey) {
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        this.zoomBy(1.25);
      } else if (e.key === "-") {
        e.preventDefault();
        this.zoomBy(0.8);
      } else if (e.key === "0") {
        e.preventDefault();
        this.fitToScreen();
      } else if (e.key === "1") {
        e.preventDefault();
        this.resetZoom();
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        this.copyImage();
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        this.saveImage();
      }
    }
  }

  zoomAt(px, py, factor) {
    const newScale = Math.max(0.05, Math.min(50, this.scale * factor));
    const ratio = newScale / this.scale;
    this.offsetX = px - ratio * (px - this.offsetX);
    this.offsetY = py - ratio * (py - this.offsetY);
    this.scale = newScale;
    this.updateTransform();
    this.updateZoomLabel();
  }

  zoomBy(factor) {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    this.zoomAt(cx, cy, factor);
  }

  getContentArea(forSidebar) {
    const sidebarW = (forSidebar && this.sidebar) ? 140 : 0;
    return {
      left: sidebarW,
      top: TOP_BAR,
      width: window.innerWidth - sidebarW,
      height: window.innerHeight - TOP_BAR,
    };
  }

  fitToScreen(forSidebar) {
    if (!this.naturalWidth || !this.naturalHeight) return;
    const area = this.getContentArea(forSidebar);
    const padding = 20;
    const toolbarH = 56;
    const maxW = area.width - padding * 2;
    const maxH = area.height - padding * 2 - toolbarH;
    const scaleW = maxW / this.naturalWidth;
    const scaleH = maxH / this.naturalHeight;
    this.scale = Math.min(scaleW, scaleH, 1);
    this.offsetX = area.left + (area.width - this.naturalWidth * this.scale) / 2;
    this.offsetY = area.top + (area.height - this.naturalHeight * this.scale) / 2;
    this.updateTransform();
    this.updateZoomLabel();
  }

  resetZoom() {
    this.scale = 1;
    const area = this.getContentArea();
    this.offsetX = area.left + (area.width - this.naturalWidth) / 2;
    this.offsetY = area.top + (area.height - this.naturalHeight) / 2;
    this.updateTransform();
    this.updateZoomLabel();
  }

  updateTransform() {
    if (!this.img) return;
    this.img.style.transform = `translate(${this.offsetX}px, ${this.offsetY}px) scale(${this.scale})`;
  }

  updateZoomLabel() {
    if (this.zoomLabel) {
      this.zoomLabel.textContent = Math.round(this.scale * 100) + "%";
    }
  }

  showToast(msg) {
    const toast = document.createElement("div");
    toast.className = "iv-toast";
    toast.textContent = msg;
    this.overlay.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("iv-toast-show"));
    setTimeout(() => {
      toast.classList.remove("iv-toast-show");
      setTimeout(() => toast.remove(), 200);
    }, 1200);
  }

  async copyImage() {
    if (!this.img || !this.img.src) return;
    try {
      const response = await fetch(this.img.src);
      const blob = await response.blob();
      const img = new Image();
      const url = URL.createObjectURL(blob);
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d").drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const pngBlob = await new Promise(r => canvas.toBlob(r, "image/png"));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      this.showToast(T.copied);
    } catch (err) {
      console.error("Image Viewer: copy failed", err);
      this.showToast(T.copyFail);
    }
  }

  showInFinder() {
    if (!this.img || !this.img.src) return;
    const src = this.allImages[this.currentIndex];
    const file = this.app.workspace.getActiveFile();
    if (!file) return;
    const clean = src.split("?")[0].replace(/^app:\/\/[^\/]+\//, "");
    const resolved = this.app.metadataCache.getFirstLinkpathDest(decodeURIComponent(clean).split("/").pop(), file);
    if (resolved && resolved.path) {
      try {
        const fullPath = this.app.vault.adapter.basePath + "/" + resolved.path;
        require("electron").shell.showItemInFolder(fullPath);
      } catch (e) {
        console.error("Image Viewer: showInFinder failed", e);
      }
    }
  }

  async saveImage() {
    if (!this.img || !this.img.src) return;

    try {
      const src = this.img.src;
      const response = await fetch(src);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;

      const urlParts = src.split("/");
      let filename = urlParts[urlParts.length - 1] || "image.png";
      filename = filename.split("?")[0];
      try { filename = decodeURIComponent(filename); } catch (_) {}

      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Image Viewer: save failed", err);
      window.open(this.img.src, "_blank");
    }
  }

  close() {
    if (!this.overlay) return;
    if (this.thumbObserver) {
      this.thumbObserver.disconnect();
      this.thumbObserver = null;
    }
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.overlay.remove();
    this.overlay = null;
    this.img = null;
    this.sidebar = null;
    this.thumbItems = null;
    this.thumbImgs = null;
    this.allImages = [];
    this.currentIndex = -1;
    this.isDragging = false;
    this.didDrag = false;
  }
}

class ImageViewerPlugin extends obsidian.Plugin {
  async onload() {
    T = buildT(this.app);
    this.viewer = new ImageViewer(this.app, this);

    this.registerDomEvent(document, "click", async (e) => {
      if (this.viewer.overlay) return;

      let target = e.target;
      let imgEl = null;

      if (target.tagName === "IMG") {
        imgEl = target;
      } else if (target.classList.contains("image-embed") || target.classList.contains("media-embed")) {
        imgEl = target.querySelector("img");
      } else if (target.closest) {
        const parent = target.closest(".image-embed, .media-embed, figure");
        if (parent) {
          imgEl = parent.querySelector("img");
        }
      }

      if (!imgEl || !imgEl.src) return;
      if (imgEl.naturalWidth < 30 || imgEl.naturalHeight < 30) return;
      if (imgEl.closest(".iv-overlay")) return;

      e.preventDefault();
      e.stopPropagation();

      let src = imgEl.src;
      if (imgEl.dataset && imgEl.dataset.src) {
        src = imgEl.dataset.src;
      }

      await this.viewer.open(src, imgEl);
    }, true);

    console.log("Image Viewer plugin loaded");
  }

  onunload() {
    if (this.viewer) {
      this.viewer.close();
    }
  }
}

module.exports = ImageViewerPlugin;
