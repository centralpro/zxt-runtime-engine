(() => {
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const block = btn.closest(".code-block");
      const code = block?.querySelector("code");
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code.innerText);
        const prev = btn.textContent;
        btn.textContent = "已复制";
        setTimeout(() => {
          btn.textContent = prev || "复制";
        }, 1200);
      } catch {
        btn.textContent = "失败";
      }
    });
  });

  const progress = document.querySelector("[data-progress]");
  const body = document.querySelector("[data-article-body]");
  if (progress && body) {
    const update = () => {
      const rect = body.getBoundingClientRect();
      const total = body.offsetHeight - window.innerHeight;
      const scrolled = Math.min(Math.max(-rect.top, 0), Math.max(total, 1));
      const pct = total > 0 ? (scrolled / total) * 100 : 100;
      progress.style.width = `${pct}%`;
    };
    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  const tocLinks = [...document.querySelectorAll(".toc__item")];
  if (tocLinks.length) {
    const headings = tocLinks
      .map((link) => document.getElementById(decodeURIComponent((link.getAttribute("href") || "").slice(1))))
      .filter(Boolean);
    const onScroll = () => {
      if (!headings.length) return;
      let current = headings[0];
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= 120) current = heading;
      }
      tocLinks.forEach((link) => {
        link.classList.toggle(
          "is-active",
          link.getAttribute("href") === `#${current.id}`,
        );
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  // 移动端目录抽屉：右侧悬浮按钮 → 点击展开/收起
  const tocFab = document.querySelector(".toc-fab");
  const tocPanel = document.querySelector(".toc");
  const tocBackdrop = document.querySelector(".toc-backdrop");
  const tocClose = document.querySelector(".toc__close");
  if (tocFab && tocPanel) {
    const setToc = (open) => {
      tocPanel.classList.toggle("is-open", open);
      tocBackdrop?.classList.toggle("is-open", open);
      document.documentElement.classList.toggle("toc-open", open);
      tocFab.setAttribute("aria-expanded", String(open));
    };
    tocFab.addEventListener("click", () =>
      setToc(!tocPanel.classList.contains("is-open")),
    );
    tocClose?.addEventListener("click", () => setToc(false));
    tocBackdrop?.addEventListener("click", () => setToc(false));
    tocPanel.addEventListener("click", (e) => {
      if (e.target.closest(".toc__item")) setToc(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setToc(false);
    });
  }
})();
