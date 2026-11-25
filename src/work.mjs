import { JAY_PHOTOS, JAY_BY_ID } from './jay-photos.mjs';
import { stockPhoto, realImage } from './photos.mjs';
const picks=['truck-and-dog','brake-assembly','excavator-hillside','equipment-wiring','forest-road-vehicle','truck-toolbox','engine-components','hydraulic-parts','tracked-machine','service-truck-hillside'];
export function workMosaic(ctx) {
 return `<section class="section work-section"><div class="wrap"><p class="work-eyebrow">From Jay’s camera</p><h2>Work, up close.</h2><div class="work-mosaic">${picks.map(id=>`<a class="work-tile" href="${ctx.link('work')}#${id}">${realImage(ctx,JAY_BY_ID[id])}</a>`).join('')}</div><p><a class="btn btn-blaze" href="${ctx.link('work')}">See the work photos</a></p></div></section>`;
}
const servicePhotos={
 'fleet-maintenance':['engine-bay','truck-toolbox','equipment-diagnostics'],
 'dot-inspections':['brake-assembly','wheel-removed'],
 'mobile-repair':['brake-assembly','brake-parts','transmission-housing'],
 'diesel-repair':['engine-top','engine-components','equipment-diagnostics'],
 'heavy-equipment-repair':['equipment-wiring','tracked-machine','hydraulic-parts'],
 'backcountry-repair':['forest-road-vehicle','roadside-tools','service-truck-hillside'],
 about:['truck-and-dog','truck-toolbox']
};
export function inlineWork(ctx,slug) {
 const ids=servicePhotos[slug]||[];
 return `<section class="section"><div class="wrap"><h2>${slug==='about'?'Along for the work':'From the camera roll'}</h2>${slug==='dot-inspections'?'<p>Mechanical details from Jay’s photos.</p>':''}<div class="work-inline">${ids.map(id=>stockPhoto(ctx,JAY_BY_ID[id])).join('')}</div><p><a class="btn btn-ghost" href="${ctx.link('work')}">Explore all work photos</a></p></div></section>`;
}
export function gallery(ctx) {
 const groups=['Fleet Maintenance','Mobile Repair','Diesel & Equipment','Backcountry','About','gallery only'];
 return groups.map(group=>`<section class="section"><div class="wrap"><h2>${group==='gallery only'?'In the workshop':group}</h2><div class="work-gallery">${JAY_PHOTOS.filter(p=>p.group===group).map(p=>`<figure class="jay-photo work-tile" id="${p.id}"><button type="button" class="photo-open" popovertarget="view-${p.id}" aria-label="Open photo: ${ctx.esc(p.alt)}">${realImage(ctx,p)}</button><a class="photo-fallback" href="${ctx.asset(p.src)}">${realImage(ctx,p)}</a><figcaption>${ctx.esc(p.alt)}</figcaption><div class="photo-popover" id="view-${p.id}" popover aria-label="${ctx.esc(p.alt)}"><button class="photo-close" type="button" popovertarget="view-${p.id}" popovertargetaction="hide" autofocus>Close photo</button>${realImage(ctx,p)}<p>${ctx.esc(p.alt)}</p></div></figure>`).join('')}</div></div></section>`).join('');
}
export function wheelSequence(ctx) {
 return `<section class="section"><div class="wrap"><h2>A closer look at the wheel assembly</h2><p>Two views: wheel removed and wheel fitted.</p><div class="wheel-sequence"><figure class="jay-photo">${realImage(ctx,JAY_BY_ID['wheel-removed'])}<figcaption>Wheel removed</figcaption></figure><figure class="jay-photo wheel-next">${realImage(ctx,JAY_BY_ID['wheel-fitted'])}<figcaption>Wheel fitted</figcaption></figure></div></div></section>`;
}
