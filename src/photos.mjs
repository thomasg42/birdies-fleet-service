// Real licensed stock photography. Source records are not client-job claims.
export const PHOTO_SLOTS = {
 'fleet-maintenance':'truck-toolbox', 'dot-inspections':'engine-bay',
 'mobile-repair':'brake-assembly', 'diesel-repair':'engine-top',
 'heavy-equipment-repair':'excavator-hillside', 'backcountry-repair':'forest-road-vehicle',
 fleet:'truck-toolbox', mobile:'brake-assembly', diesel:'equipment-diagnostics', backcountry:'forest-road-vehicle',
 about:'truck-and-dog', 'service-area':'service-truck-hillside', faq:'roadside-tools', privacy:'truck-toolbox', work:'excavator-hillside'
};
export function photoFor(ctx, slot = ctx.slug) {
 return ctx.SITE.photos[PHOTO_SLOTS[slot] || (slot.startsWith('service-area/') ? 'service-truck-hillside' : '')] || null;
}
export function stockPhoto(ctx, photo, className = 'section-photo', eager = false) {
 if (!photo) return '';
 if (photo.real) return '<figure class="jay-photo '+className+'">'+realImage(ctx,photo,eager)+'<figcaption>'+ctx.esc(photo.alt)+'</figcaption></figure>';
 return '<figure class="stock-photo '+className+'"><img src="'+ctx.asset(photo.src)+'" alt="'+ctx.esc(photo.alt)+'" width="'+photo.width+'" height="'+photo.height+'" loading="'+(eager?'eager':'lazy')+'" decoding="async"><figcaption><a href="'+ctx.esc(photo.source)+'" target="_blank" rel="noopener noreferrer">Stock photo · '+ctx.esc(photo.credit)+'</a></figcaption></figure>';
}
export function forestPhoto(ctx, backcountry = false) {
 if (backcountry) return '<img class="forest-photo" src="'+ctx.asset('photos/jay/jay-forest-road-vehicle-1280.webp')+'" alt="" width="960" height="1280" loading="lazy" decoding="async">';
 return '<picture class="forest-photo"><source media="(max-width: 600px)" srcset="'+ctx.asset('photos/forest-hero-mobile.webp')+'"><img src="'+ctx.asset('photos/forest-hero.webp')+'" alt="" width="1600" height="1000" fetchpriority="high" decoding="async"></picture>';
}

export function realImage(ctx, p, eager=false) {
 return `<img src="${ctx.asset(p.src)}" srcset="${ctx.asset(p.small)} ${p.smallWidth}w, ${ctx.asset(p.src)} ${p.width}w" sizes="(max-width: 700px) 92vw, 50vw" alt="${ctx.esc(p.alt)}" width="${p.width}" height="${p.height}" loading="${eager?'eager':'lazy'}" decoding="async">`;
}
