// Shows the Word quote before it's saved: reads the finished document's own parts (docx-builder.js's files) and lays them out as
// letter-size pages. Covers only what docx-builder.js and the letterhead use. Word may break a page a line earlier or later.
const PAGE = {w: 816, h: 1056, top: 153.6, side: 96, bottom: 124.8, edge: 48};       // CSS pixels, from the template's page setup

function docxPages(files) {
  const part = n => (files.find(f => f[0] === n) || [])[1], text = n => new TextDecoder().decode(part(n) || new Uint8Array());
  const xml = n => new DOMParser().parseFromString(text(n), "application/xml");
  const rels = n => new Map([...xml(`word/_rels/${n}.rels`).getElementsByTagName("Relationship")].map(r => [r.getAttribute("Id"), r.getAttribute("Target")]));
  const kid = (el, name) => el && [...el.children].find(c => c.nodeName === name);
  const val = (el, name, attr = "w:val") => { const k = kid(el, name); return k ? k.getAttribute(attr) : null; };
  const el = (tag, css, ...inner) => { const e = document.createElement(tag); e.style.cssText = css || ""; e.append(...inner); return e; };
  const px = twips => Number(twips) / 15, emu = n => Number(n) / 9525;

  function image(drawing, links) {
    const at = drawing.getElementsByTagName("wp:extent")[0], target = links.get((drawing.getElementsByTagName("a:blip")[0] || drawing).getAttribute("r:embed"));
    const bytes = part("word/" + target);
    if (!at || !bytes) return "";
    const y = drawing.getElementsByTagName("wp:posOffset")[0], right = /right/.test((drawing.getElementsByTagName("wp:align")[0] || {}).textContent);
    const img = el("img", `position:absolute;${right ? "right" : "left"}:0;top:${y ? emu(y.textContent) : 0}px;width:${emu(at.getAttribute("cx"))}px;height:${emu(at.getAttribute("cy"))}px`);
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    img.src = `data:image/${/\.png$/i.test(target) ? "png" : "jpeg"};base64,${btoa(s)}`;
    img.alt = "";
    return img;
  }
  function run(r, links, linked) {
    const p = kid(r, "w:rPr"), drawing = r.getElementsByTagName("w:drawing")[0];
    if (drawing) return image(drawing, links);
    const color = val(p, "w:color") || (linked ? "0563C1" : ""), size = Number(val(p, "w:sz") || 22) / 2;
    const s = el("span", `font-size:${size * 4 / 3}px;${kid(p, "w:b") ? "font-weight:700;" : ""}${color ? `color:#${color};` : ""}${linked || kid(p, "w:u") ? "text-decoration:underline;" : ""}`);
    s.textContent = [...r.children].filter(c => c.nodeName === "w:t").map(c => c.textContent).join("");
    return s;
  }
  function paragraph(p, links) {
    const pr = kid(p, "w:pPr"), sp = kid(pr, "w:spacing"), bullet = kid(pr, "w:numPr"), jc = val(pr, "w:jc"), shade = val(pr, "w:shd", "w:fill");
    const d = el("div", `position:relative;white-space:pre-wrap;line-height:1.22;font-size:0;padding:${sp ? px(sp.getAttribute("w:before") || 0) : 0}px 0 ${sp ? px(sp.getAttribute("w:after") ?? 160) : 0}px ${bullet ? 48 : 0}px;` +
      `text-align:${jc || "left"};${shade ? `background:#${shade};` : ""}`);
    const add = (node, linked) => {
      for (const c of node.children) {
        if (c.nodeName === "w:r") d.append(run(c, links, linked));
        else if (c.nodeName === "w:hyperlink") add(c, true);
        else if (c.nodeName === "w:sdt") add(kid(c, "w:sdtContent"), linked);
      }
    };
    add(p, false);
    const first = d.querySelector("span"), size = first ? first.style.fontSize : "14.67px";
    d.style.minHeight = `calc(${size} * 1.22)`;
    if (bullet) d.prepend(el("span", `position:absolute;left:24px;font-size:${size}`, "-"));
    return d;
  }
  function table(t, links) {
    const cols = [...kid(t, "w:tblGrid").children].map(c => px(c.getAttribute("w:w"))), pr = kid(t, "w:tblPr"), b = kid(pr, "w:tblBorders"), line = n => {
      const x = kid(b, "w:" + n);
      return x ? `${Number(x.getAttribute("w:sz")) / 6}px solid #${x.getAttribute("w:color")}` : "0";
    };
    const pad = px(val(kid(pr, "w:tblCellMar"), "w:left", "w:w") || 108), rows = [...t.children].filter(c => c.nodeName === "w:tr");
    return rows.map((tr, i) => {
      let c = 0;
      const row = el("div", `display:grid;grid-template-columns:${cols.map(w => w + "px").join(" ")};width:${cols.reduce((x, y) => x + y, 0)}px;margin:0 auto;box-sizing:border-box;` +
        `border-top:${line(i ? "insideH" : "top")};${i === rows.length - 1 ? `border-bottom:${line("bottom")};` : ""}border-left:${line("left")};border-right:${line("right")}`);
      for (const tc of [...tr.children].filter(x => x.nodeName === "w:tc")) {
        const cp = kid(tc, "w:tcPr"), span = Number(val(cp, "w:gridSpan") || 1), fill = val(cp, "w:shd", "w:fill");
        row.append(el("div", `grid-column:span ${span};min-width:0;padding:0 ${pad}px;display:flex;flex-direction:column;justify-content:center;${fill ? `background:#${fill};` : ""}${c ? `border-left:${line("insideV")};` : ""}`,
          ...[...tc.children].filter(x => x.nodeName === "w:p").map(x => paragraph(x, links))));
        c += span;
      }
      row.keep = !!tr.getElementsByTagName("w:keepNext").length;
      return row;
    });
  }

  const links = rels("document.xml"), blocks = [];
  for (const b of xml("word/document.xml").getElementsByTagName("w:body")[0].children) {
    if (b.nodeName === "w:p") { const d = paragraph(b, links); d.keep = !!kid(kid(b, "w:pPr"), "w:keepNext"); blocks.push(d); }
    else if (b.nodeName === "w:tbl") blocks.push(...table(b, links));
  }
  const edge = (n, css) => {
    const d = el("div", `position:absolute;left:${PAGE.side}px;right:${PAGE.side}px;${css}`), l = rels(n + ".xml");
    for (const p of xml(`word/${n}.xml`).documentElement?.children || []) if (p.nodeName === "w:p") d.append(paragraph(p, l));
    return d;
  };
  const newPage = () => el("div", `position:relative;width:${PAGE.w}px;height:${PAGE.h}px;overflow:hidden;background:#fff;color:#000;font-family:DocBody,DocAlt,sans-serif`,
    edge("header1", `top:${PAGE.edge}px`), edge("footer1", `bottom:${PAGE.edge}px`));

  // Measured on a hidden sheet, then dealt out page by page. Blocks marked "keep with next" move together.
  const sheet = el("div", `position:absolute;visibility:hidden;left:0;top:0;width:${PAGE.w - 2 * PAGE.side}px;font-family:DocBody,DocAlt,sans-serif`, ...blocks);
  document.body.append(sheet);
  const heights = blocks.map(b => b.getBoundingClientRect().height), room = PAGE.h - PAGE.top - PAGE.bottom, pages = [];
  let body = null, left = 0;
  for (let i = 0; i < blocks.length;) {
    let j = i;
    while (j < blocks.length - 1 && blocks[j].keep) j++;
    const need = heights.slice(i, j + 1).reduce((a, b) => a + b, 0);
    if (!body || need > left && left < room) {
      const page = newPage();
      body = el("div", `position:absolute;left:${PAGE.side}px;right:${PAGE.side}px;top:${PAGE.top}px`);
      page.append(body);
      pages.push(page);
      left = room;
    }
    if (need > room) j = i;                 // a group longer than a page can't stay together
    for (; i <= j; i++) { body.append(blocks[i]); left -= heights[i]; }
  }
  sheet.remove();
  return pages;
}

// Fits the pages to the screen. A tap zooms in on that spot, another zooms back out.
function showPages(box, pages) {
  const inner = document.createElement("div"), frame = document.createElement("div"), tall = pages.length * (PAGE.h + 14) - 14;
  inner.style.cssText = `display:flex;flex-direction:column;gap:14px;width:${PAGE.w}px;transform-origin:0 0`;
  frame.style.cssText = "overflow:hidden;margin:0 auto";
  inner.append(...pages);
  frame.append(inner);
  box.replaceChildren(frame);
  let big = false;
  const fit = () => Math.min(1, box.clientWidth / PAGE.w), scale = () => big ? 1 : fit();
  const size = () => {
    inner.style.transform = `scale(${scale()})`;
    frame.style.width = PAGE.w * scale() + "px";
    frame.style.height = tall * scale() + "px";
  };
  box.onclick = e => {
    if (fit() >= 1) return;
    const r = frame.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    big = !big;
    size();
    const n = frame.getBoundingClientRect();
    box.scrollLeft = x * n.width - box.clientWidth / 2;
    window.scrollTo(0, window.scrollY + n.top + y * n.height - window.innerHeight / 2);
  };
  window.onresize = size;
  size();
}
