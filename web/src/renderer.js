import { marked } from 'marked';
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function el(tag,className,text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }
export function button(text,fn,className='btn') { const b = el('button',className,text); b.type = 'button'; b.addEventListener('click',fn); return b; }
export const inputFocus = target => target?.closest('input,textarea,select,[contenteditable]');
export function setAnswer(answer,value,defaultValue) {
 answer.value = value; answer.untouched = false;
 answer.source = defaultValue === undefined ? 'user_input' : JSON.stringify(value) === JSON.stringify(defaultValue) ? 'ai_default' : 'user_override';
 if (defaultValue !== undefined) answer.ai_default = defaultValue;
}
// Multi-select provenance is per option: a checked option is the user's once they have clicked it,
// and stays an AI suggestion (neutral) until then. `confirmed` lists the user's own checked values.
export function confirmedValues(answer) { return Array.isArray(answer.confirmed) ? answer.confirmed : answer.untouched || !Array.isArray(answer.value) ? [] : answer.value; }
export function toggleMulti(answer,value,defaultValue) {
 const current = Array.isArray(answer.value) ? answer.value : [], confirmed = confirmedValues(answer);
 let next = current, mine;
 if (current.includes(value) && !confirmed.includes(value)) mine = [...confirmed,value];
 else if (current.includes(value)) { next = current.filter(v => v !== value); mine = confirmed.filter(v => v !== value); }
 else { next = [...current,value]; mine = [...confirmed,value]; }
 setAnswer(answer,next,defaultValue); answer.confirmed = mine.filter(v => next.includes(v));
}
// Changed by the user away from what the agent suggested (confirming a suggestion is not a change).
export const isModified = answer => !answer.untouched && answer.source !== 'ai_default';
export function activeClass(answer,value) {
 if (Array.isArray(answer.value)) return !answer.value.includes(value) ? '' : confirmedValues(answer).includes(value) ? 'active-user' : 'active-ai';
 return answer.value !== value ? '' : answer.source === 'ai_default' && answer.untouched ? 'active-ai' : 'active-user';
}
// A question the agent changed since the user's last answer. The hint says so in words (colour alone did not),
// and stays in step with the answer: it hides once the user picks again and returns if they reset.
export function reviewHint(container,answer) {
 const hint = el('p','review-hint','Changed in this revision. Check your answer.');
 container.append(hint);
 const sync = (current = answer) => {
   hint.hidden = !current.needs_review;
   if (container.classList.contains('section')) container.classList.toggle('needs-review',!!current.needs_review);
 };
 sync(); return sync;
}
// Links leave the review open and start in a new tab, except jumps within the page and links whose author chose a target.
export function linkOut(link) { link.rel = 'noopener noreferrer'; if (!link.hasAttribute('target') && !link.getAttribute('href')?.startsWith('#')) link.target = '_blank'; return link; }
const loads = new Map();
export function loadEngine(name,boot={}) {
 if (window.__QSHEET_ENGINES__?.[name]) return Promise.resolve(window.__QSHEET_ENGINES__[name]);
 if (!loads.has(name)) loads.set(name,new Promise((resolve,reject) => {
   const script = document.createElement('script'); script.src = `${boot.basePath || ''}/assets/vendor/${name}.js`; if (boot.cspNonce) script.nonce = boot.cspNonce;
   script.onload = () => resolve(window.__QSHEET_ENGINES__[name]); script.onerror = () => reject(new Error(`Could not load local ${name} engine`)); document.head.append(script);
 })); return loads.get(name);
}
let diagramId = 0, viz;
// Diagrams use the page's own colours and type, so both engines read as one set in either theme.
const mermaidSources = new WeakMap();
async function drawMermaid(panel,source,boot) {
 const engine = await loadEngine('mermaid',boot), mermaid = engine.default || engine;
 const styles = getComputedStyle(document.documentElement), token = name => styles.getPropertyValue('--'+name).trim();
 const ink = token('ink'), soft = token('ink-secondary'), line = token('ink-muted'), node = token('sheet'), edge = token('border-strong'), band = token('chrome-subtle'), accent = token('accent-soft');
 mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'base',fontSize:13,fontFamily:token('font-sans'),
   themeVariables:{darkMode:document.documentElement.dataset.theme === 'dark',fontSize:'13px',background:token('sheet-subtle'),
     primaryColor:node,primaryTextColor:ink,primaryBorderColor:edge,secondaryColor:band,secondaryTextColor:ink,secondaryBorderColor:edge,tertiaryColor:band,tertiaryTextColor:ink,tertiaryBorderColor:edge,
     lineColor:line,textColor:ink,mainBkg:node,nodeBorder:edge,clusterBkg:band,clusterBorder:edge,titleColor:ink,edgeLabelBackground:token('sheet-subtle'),
     actorBkg:node,actorBorder:edge,actorTextColor:ink,actorLineColor:edge,signalColor:line,signalTextColor:soft,labelBoxBkgColor:band,labelBoxBorderColor:edge,labelTextColor:ink,loopTextColor:soft,
     noteBkgColor:accent,noteBorderColor:token('accent-border'),noteTextColor:ink,activationBkgColor:band,activationBorderColor:edge},
   sequence:{mirrorActors:false,width:96,height:36,actorMargin:32,messageMargin:30,diagramMarginX:4,diagramMarginY:4,actorFontSize:13,messageFontSize:12.5,noteFontSize:12.5},
   flowchart:{nodeSpacing:32,rankSpacing:36,padding:10}});
 const {svg} = await mermaid.render('qsheet-diagram-'+(++diagramId),source); panel.innerHTML = svg; mermaidSources.set(panel,{source,boot});
}
// Mermaid bakes colours into its SVG, so a theme switch draws it again. Graphviz follows the theme through CSS.
export async function redrawDiagrams(root) {
 for (const panel of root.querySelectorAll('.diagram.mermaid')) { const drawn = mermaidSources.get(panel); if (drawn) try { await drawMermaid(panel,drawn.source,drawn.boot); } catch { /* keep the last good drawing */ } }
}
const GRAPHVIZ_DEFAULTS = {graphAttributes:{bgcolor:'transparent',nodesep:.35,ranksep:.4,fontname:'Helvetica',fontsize:13},nodeAttributes:{shape:'box',style:'rounded',fontname:'Helvetica',fontsize:13,height:.4,margin:'0.16,0.06'},edgeAttributes:{fontname:'Helvetica',fontsize:12,arrowsize:.65}};
// Colours the author set are kept; everything Graphviz drew in its default black takes the page's colours.
// A label on an author-filled node is black or white, whichever reads against that fill.
function themeGraphviz(svg) {
 const box = svg.viewBox.baseVal; svg.setAttribute('width',Math.ceil(box.width)); svg.setAttribute('height',Math.ceil(box.height)); // 1pt drawn as 1px, so labels keep their size
 for (const shape of svg.querySelectorAll('path,polygon,ellipse,polyline')) {
   if (shape.getAttribute('stroke') === 'black') shape.classList.add('gv-line');
   if (shape.getAttribute('fill') === 'black') shape.classList.add('gv-solid');
   else if (shape.getAttribute('fill') === 'none' && shape.closest('.node')) shape.classList.add('gv-node');
 }
 for (const text of svg.querySelectorAll('text')) {
   if (text.hasAttribute('fill')) continue;
   const fill = text.closest('.node')?.querySelector('path,polygon,ellipse')?.getAttribute('fill');
   const probe = fill && !['none','transparent'].includes(fill) ? document.createElement('canvas').getContext('2d') : null;
   if (!probe) { text.classList.add('gv-text'); continue; }
   probe.fillStyle = fill; probe.fillRect(0,0,1,1); const [r,g,b] = probe.getImageData(0,0,1,1).data;
   text.setAttribute('fill',r*.299+g*.587+b*.114 > 140 ? '#15191f' : '#ffffff');
 }
 return svg;
}
export async function enhanceRich(root,boot={}) {
 for (const quote of root.querySelectorAll('blockquote')) {
   const first = quote.querySelector('p'); const marker = first?.textContent.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
   if (marker) { quote.classList.add('callout',`callout-${marker[1].toLowerCase()}`); first.innerHTML = first.innerHTML.replace(/^\[!\w+\]\s*/,`<strong>${marker[1][0]+marker[1].slice(1).toLowerCase()}</strong> `); }
 }
 for (const code of root.querySelectorAll('pre > code')) {
   const lang = code.className.match(/language-([\w-]+)/)?.[1]; if (!lang) continue;
   try {
     if (lang === 'mermaid') {
       const panel = el('div','diagram mermaid'); await drawMermaid(panel,code.textContent,boot); code.parentElement.replaceWith(panel);
     } else if (['dot','graphviz'].includes(lang)) {
       const engine = await loadEngine('viz',boot); viz ||= engine.instance(); const instance = await viz; const panel = el('div','diagram graphviz');
       panel.append(themeGraphviz(instance.renderSVGElement(code.textContent,GRAPHVIZ_DEFAULTS))); code.parentElement.replaceWith(panel);
     } else {
       const engine = await loadEngine('prism',boot), prism = engine.default || engine; if (prism.languages[lang]) code.innerHTML = prism.highlight(code.textContent,prism.languages[lang],lang);
     }
   } catch (error) { const warning = el('div','render-error',`${lang}: ${error.message}`); code.parentElement.after(warning); }
 }
 // Work on text nodes so math never mutates code, attributes, SVGs, or widget source.
 const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT), nodes = [];
 while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('code,pre,script,style,svg,.katex')) nodes.push(walker.currentNode);
 const mathNodes = nodes.filter(n => /\$[^$]/.test(n.textContent));
 if (mathNodes.length) {
   const engine = await loadEngine('katex',boot), katex = engine.default || engine;
   if (!document.querySelector('[data-qsheet-katex-css]')) { const link = el('link'); link.rel = 'stylesheet'; link.href = `${boot.basePath || ''}/assets/vendor/katex.css`; link.dataset.qsheetKatexCss = ''; document.head.append(link); }
   for (const node of mathNodes) {
     const text = node.textContent, fragment = document.createDocumentFragment(); let last = 0;
     for (const match of text.matchAll(/\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g)) {
       fragment.append(document.createTextNode(text.slice(last,match.index))); const display = !!match[1], span = el(display ? 'div' : 'span',display ? 'math-display' : 'math-inline');
       katex.render(match[1] || match[2],span,{displayMode:display,throwOnError:false,trust:false}); fragment.append(span); last = match.index+match[0].length;
     }
     fragment.append(document.createTextNode(text.slice(last))); node.replaceWith(fragment);
   }
 }
 return root;
}
// Inline markdown for table cells and short fields: links, emphasis, code and math, with single
// newlines kept as line breaks. No block constructs, so "1. foo" stays text rather than becoming a list.
export async function renderInline(md,boot={}) {
 const root = el('span','inline-md'); root.innerHTML = marked.parseInline(String(md ?? ''),{gfm:true,breaks:true});
 if (boot.safeHtml || boot.meta?.safeHtml) { const engine = await loadEngine('dompurify',boot), purifier = engine.default || engine; root.innerHTML = purifier.sanitize(root.innerHTML,{USE_PROFILES:{html:true}}); }
 for (const a of root.querySelectorAll('a')) linkOut(a);
 await enhanceRich(root,boot); return root;
}
export async function renderMarkdown(md,boot={}) {
 const notes = [], footnotes = new Map();
 const allProse = boot.document?.prose?.map(s => s.markdown).join('\n') || '';
 for (const match of allProse.matchAll(/^\[\^([^\]]+)\]:\s*(.*)$/gm)) footnotes.set(match[1],match[2]);
 md = md.replace(/^\[\^([^\]]+)\]:\s*(.*)$/gm,(_,id,body) => { footnotes.set(id,body); return ''; });
 md = md.replace(/\[\^([^\]]+)\]/g,(_,id) => { if (!footnotes.has(id)) return `[^${id}]`; if (!notes.includes(id)) notes.push(id); return `<sup><a href="#fn-${escapeHtml(id)}">${notes.indexOf(id)+1}</a></sup>`; });
 const root = el('div','markdown'); root.innerHTML = marked.parse(md,{gfm:true,breaks:false});
 if (notes.length) { const list = el('ol','footnotes'); for (const id of notes) { const li = el('li'); li.id = 'fn-'+id; li.innerHTML = marked.parseInline(footnotes.get(id)); list.append(li); } root.append(list); }
 if (boot.safeHtml || boot.meta?.safeHtml) { const engine = await loadEngine('dompurify',boot), purifier = engine.default || engine; root.innerHTML = purifier.sanitize(root.innerHTML,{USE_PROFILES:{html:true,svg:true,svgFilters:true}}); }
 for (const img of root.querySelectorAll('img')) { if (boot.basePath && img.getAttribute('src')?.startsWith('/c/')) img.src = boot.basePath+img.getAttribute('src'); img.loading = 'lazy'; img.decoding = 'async'; }
 for (const a of root.querySelectorAll('a')) linkOut(a);
 await enhanceRich(root,boot); return root;
}
