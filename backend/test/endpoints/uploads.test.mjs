// Subida de imagenes: avatar, banner y portadas de beats (se guardan en la base de datos)
import { BASE, http } from './_helpers.mjs';

export const title = 'UPLOADS  (imagenes: avatar, banner, portada)';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const form = (field, bytes, type, name) => {
  const fd = new FormData();
  fd.append(field, new Blob([bytes], { type }), name);
  return fd;
};

export async function run(t) {
  const { check, newUser, beatForm } = t;
  const artist = await newUser('ARTIST', { fresh: true });
  let r;

  // ---------- avatar ----------
  r = await http('/users/profile/avatar', { method: 'POST', form: form('avatar', PNG, 'image/png', 'a.png'), token: artist.token });
  const avatar1 = r.b?.avatarUrl;
  check('POST', '/users/profile/avatar', r, 'sube el avatar y queda en /media/<id>', r.s === 201 && /^\/media\/[0-9a-f-]{36}$/.test(avatar1 || ''), JSON.stringify(r.b)?.slice(0, 120));
  if (!avatar1) return;

  r = await http(avatar1);
  const bytes = Buffer.from(await r.r.arrayBuffer());
  check('GET', avatar1.slice(0, 22) + '...', r, 'se sirve con su tipo y los mismos bytes', r.s === 200 && r.r.headers.get('content-type') === 'image/png' && bytes.equals(PNG), r.r.headers.get('content-type'));
  check('GET', '/media/:id (cache)', r, 'cache larga e inmutable (no se vuelve a descargar)', /immutable/.test(r.r.headers.get('cache-control') || '') && !!r.r.headers.get('etag') && r.r.headers.get('cross-origin-resource-policy') === 'cross-origin', r.r.headers.get('cache-control'));

  const etag = r.r.headers.get('etag');
  const res304 = await fetch(BASE + avatar1, { headers: { 'If-None-Match': etag } });
  check('GET', '/media/:id (ETag)', { s: res304.status, ms: 0 }, 'responde 304 si el navegador ya la tiene', res304.status === 304, res304.status);

  r = await http('/auth/me', { token: artist.token });
  check('GET', '/auth/me', r, 'el perfil apunta al avatar guardado', r.s === 200 && r.b.avatarUrl === avatar1, r.b?.avatarUrl);

  // reemplazar: la anterior se borra
  r = await http('/users/profile/avatar', { method: 'POST', form: form('avatar', Buffer.concat([PNG, Buffer.from([0])]), 'image/png', 'b.png'), token: artist.token });
  const avatar2 = r.b?.avatarUrl;
  check('POST', '/users/profile/avatar', r, 'reemplazar el avatar da una URL nueva', r.s === 201 && avatar2 && avatar2 !== avatar1, avatar2);
  r = await http(avatar1);
  check('GET', 'avatar anterior', r, 'la imagen vieja se borra (no se acumula basura)', r.s === 404, r.s);
  r = await http(avatar2);
  check('GET', 'avatar nuevo', r, 'la nueva se sirve', r.s === 200, r.s);

  // ---------- tamano y formatos ----------
  r = await http('/users/profile/avatar', { method: 'POST', form: form('avatar', Buffer.alloc(6 * 1024 * 1024, 1), 'image/jpeg', 'foto.jpg'), token: artist.token });
  check('POST', '/users/profile/avatar', r, 'una foto de 6 MB ahora si se acepta', r.s === 201, JSON.stringify(r.b)?.slice(0, 100));

  r = await http('/users/profile/avatar', { method: 'POST', form: form('avatar', Buffer.alloc(11 * 1024 * 1024, 1), 'image/jpeg', 'enorme.jpg'), token: artist.token, retry429: false });
  check('POST', '/users/profile/avatar', r, '11 MB -> 413 con mensaje en español', r.s === 413 && /10 MB/.test(r.b?.message || '') && !/File too large/.test(r.b?.message || ''), JSON.stringify(r.b));

  for (const [type, label] of [['image/gif', 'GIF'], ['image/heic', 'HEIC'], ['text/html', 'HTML disfrazado']]) {
    r = await http('/users/profile/avatar', { method: 'POST', form: form('avatar', PNG, type, 'x'), token: artist.token });
    check('POST', '/users/profile/avatar', r, `${label} -> 400 con mensaje claro`, r.s === 400 && /JPG, PNG o WEBP/.test(r.b?.message || ''), JSON.stringify(r.b));
  }

  r = await http('/users/profile/avatar', { method: 'POST', form: form('avatar', PNG, 'image/png', 'a.png') });
  check('POST', '/users/profile/avatar', r, 'sin sesion -> 401', r.s === 401, r.s);

  // El avatar vigente es el ultimo que se subio bien (el de 6 MB)
  r = await http('/auth/me', { token: artist.token });
  const avatarNow = r.b?.avatarUrl;

  // ---------- banner ----------
  r = await http('/users/profile/banner', { method: 'POST', form: form('banner', PNG, 'image/png', 'b.png'), token: artist.token });
  const banner = r.b?.artist?.bannerUrl;
  check('POST', '/users/profile/banner', r, 'sube el banner y queda en la ficha del artista', r.s === 201 && /^\/media\//.test(banner || ''), JSON.stringify(r.b?.artist)?.slice(0, 100));
  r = await http('/auth/me', { token: artist.token });
  check('GET', '/auth/me', r, 'el banner persiste en el perfil', r.b?.artist?.bannerUrl === banner, r.b?.artist?.bannerUrl);
  if (banner) {
    r = await http(banner);
    check('GET', banner.slice(0, 22) + '...', r, 'el banner se sirve', r.s === 200, r.s);
  }

  // ---------- portada de beat ----------
  r = await http('/tracks', { method: 'POST', form: beatForm({ title: 'Con portada' }), token: artist.token });
  const cover = r.b?.coverUrl;
  const trackId = r.b?.id;
  check('POST', '/tracks', r, 'el beat guarda su portada en /media/<id>', r.s === 201 && /^\/media\//.test(cover || ''), JSON.stringify(r.b)?.slice(0, 120));
  if (cover) {
    r = await http(cover);
    check('GET', cover.slice(0, 22) + '...', r, 'la portada se sirve', r.s === 200 && r.r.headers.get('content-type') === 'image/png', r.s);
  }

  // beat SIN portada: usa el avatar del artista, y borrarlo NO debe borrar el avatar
  const fd = new FormData();
  fd.append('title', 'Sin portada');
  fd.append('price', '25000');
  fd.append('audio', new Blob([Buffer.alloc(2048, 1)], { type: 'audio/mpeg' }), 'x.mp3');
  r = await http('/tracks', { method: 'POST', form: fd, token: artist.token });
  const noCoverId = r.b?.id;
  check('POST', '/tracks', r, 'un beat sin portada muestra el avatar del artista', r.s === 201 && r.b?.coverUrl === avatarNow, r.b?.coverUrl);
  if (noCoverId) {
    r = await http('/tracks/' + noCoverId, { method: 'DELETE', token: artist.token });
    check('DELETE', '/tracks/:id', r, 'borrar ese beat', r.s === 200, r.s);
    r = await http(avatarNow);
    check('GET', 'avatar del artista', r, 'borrar un beat sin portada NO borra el avatar', r.s === 200, r.s);
  }

  if (trackId) {
    r = await http('/tracks/' + trackId, { method: 'DELETE', token: artist.token });
    check('DELETE', '/tracks/:id', r, 'borrar el beat con portada', r.s === 200, r.s);
    if (cover) {
      r = await http(cover);
      check('GET', 'portada borrada', r, 'su portada propia tambien se borra', r.s === 404, r.s);
    }
  }

  // ---------- /media ----------
  r = await http('/media/no-es-un-uuid');
  check('GET', '/media/:id', r, 'id invalido -> 404', r.s === 404, r.s);
  r = await http('/media/3f2b8c1e-9a4d-4e6b-8c2a-1d5e7f9a0b3c');
  check('GET', '/media/:id', r, 'id inexistente -> 404', r.s === 404, r.s);

  // Una pagina con muchas imagenes no debe toparse con el limite de peticiones
  const burst = await Promise.all(Array.from({ length: 140 }, () => fetch(BASE + avatarNow).then((x) => x.status)));
  check('GET', '/media/:id (x140)', { s: burst.every((s) => s === 200) ? 200 : Math.max(...burst), ms: 0 }, '140 cargas seguidas no se bloquean (sin limite de peticiones)', burst.every((s) => s === 200), `estados: ${[...new Set(burst)].join(',')}`);
}
