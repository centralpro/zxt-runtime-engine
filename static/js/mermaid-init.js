/**
 * mermaid-init.js — 主题感知的 Mermaid 渲染
 *
 * 流程图随整站白天/黑夜切换：配色写死在 SVG 里，因此监听
 * <html> data-theme 变化并重渲染（还原源码 → 换 themeVariables → 重跑）。
 * 两套调色板与 runtime.css 的 :root / [data-theme="day"] 一一对应。
 */
(() => {
  const nodes = [...document.querySelectorAll("pre.mermaid")];
  if (!nodes.length || typeof mermaid === "undefined") return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 与 runtime.css 调色板对应：夜晚 = :root 深色，白天 = [data-theme="day"] 纸色 */
  const PALETTES = {
    night: {
      darkMode: true,
      background: "#121C2E",
      primaryColor: "#182338",
      primaryTextColor: "#F4EDE3",
      primaryBorderColor: "rgba(244, 237, 227, 0.18)",
      secondaryColor: "#0B1424",
      secondaryTextColor: "#C4CBD6",
      tertiaryColor: "#070E18",
      tertiaryTextColor: "#8B97A8",
      lineColor: "#C4CBD6",
      textColor: "#F4EDE3",
      mainBkg: "#182338",
      nodeBorder: "rgba(244, 237, 227, 0.18)",
      clusterBkg: "#0B1424",
      titleColor: "#F4EDE3",
      edgeLabelBackground: "#121C2E",
      actorBkg: "#182338",
      actorTextColor: "#F4EDE3",
      signalColor: "#E8A35A",
      noteBkgColor: "#182338",
      noteTextColor: "#F4EDE3",
    },
    day: {
      darkMode: false,
      background: "#FBF7EE",
      primaryColor: "#FFFFFF",
      primaryTextColor: "#1C2433",
      primaryBorderColor: "rgba(28, 36, 51, 0.18)",
      secondaryColor: "#F1EAD9",
      secondaryTextColor: "#3D475A",
      tertiaryColor: "#EAE3D4",
      tertiaryTextColor: "#6E788C",
      lineColor: "#3D475A",
      textColor: "#1C2433",
      mainBkg: "#FFFFFF",
      nodeBorder: "rgba(28, 36, 51, 0.18)",
      clusterBkg: "#F1EAD9",
      titleColor: "#1C2433",
      edgeLabelBackground: "#FBF7EE",
      actorBkg: "#FFFFFF",
      actorTextColor: "#1C2433",
      signalColor: "#A85A22",
      noteBkgColor: "#FFFFFF",
      noteTextColor: "#1C2433",
    },
  };

  const currentTheme = () =>
    document.documentElement.getAttribute("data-theme") === "day" ? "day" : "night";

  /* 渲染后 innerHTML 被 SVG 替换，重渲染前用备份还原源码 */
  nodes.forEach((n) => {
    if (!n.dataset.mermaidSource) n.dataset.mermaidSource = n.textContent;
  });

  let renderedTheme = null;
  let rendering = false;

  async function render(theme) {
    if (rendering) return;
    rendering = true;
    mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      securityLevel: "strict",
      fontFamily: '"Manrope", "PingFang SC", "Noto Sans SC", sans-serif',
      themeVariables: PALETTES[theme],
      flowchart: {
        useMaxWidth: true,
        htmlLabels: true,
        curve: reducedMotion ? "linear" : "basis",
      },
      sequence: {
        useMaxWidth: true,
        mirrorActors: false,
      },
    });
    for (const n of nodes) {
      n.removeAttribute("data-processed");
      n.textContent = n.dataset.mermaidSource;
    }
    try {
      await mermaid.run({ nodes });
      renderedTheme = theme;
    } catch (err) {
      console.error("Mermaid render failed:", err);
      nodes.forEach((node) => {
        node.closest(".mermaid-block")?.classList.add("mermaid-block--error");
      });
    } finally {
      rendering = false;
      // 渲染期间主题又变了 → 追渲染一次
      const t = currentTheme();
      if (t !== renderedTheme) render(t);
    }
  }

  render(currentTheme());

  /* daynight.js 驱动 data-theme；变化时重渲染（apply 已做同值防抖） */
  new MutationObserver(() => {
    const t = currentTheme();
    if (t !== renderedTheme && !rendering) render(t);
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
})();
