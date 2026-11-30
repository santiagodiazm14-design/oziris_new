import {
  imageFileFilter,
  isSafeMediaUrl,
  trackFileFilter,
} from './upload.utils';

describe('upload.utils', () => {
  it('imageFileFilter acepta imágenes y rechaza otros tipos', () => {
    const ok = jest.fn();
    imageFileFilter(null, { mimetype: 'image/png' }, ok);
    expect(ok).toHaveBeenCalledWith(null, true);

    const bad = jest.fn();
    imageFileFilter(null, { mimetype: 'application/x-msdownload' }, bad);
    expect(bad.mock.calls[0][1]).toBe(false);
    expect(bad.mock.calls[0][0]).toBeInstanceOf(Error);
  });

  it('isSafeMediaUrl acepta /media/<uuid>, /uploads y http(s); rechaza lo demás', () => {
    const id = '3f2b8c1e-9a4d-4e6b-8c2a-1d5e7f9a0b3c';
    expect(isSafeMediaUrl(`/media/${id}`)).toBe(true);
    expect(isSafeMediaUrl('/uploads/abc.png')).toBe(true);
    expect(isSafeMediaUrl('https://cdn.com/x.png')).toBe(true);
    expect(isSafeMediaUrl('/media/no-es-uuid')).toBe(false);
    expect(isSafeMediaUrl(`/media/${id}/../x`)).toBe(false);
    expect(isSafeMediaUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeMediaUrl('/etc/passwd')).toBe(false);
  });

  it('trackFileFilter valida audio en audio y imagen en portada', () => {
    const a = jest.fn();
    trackFileFilter(null, { fieldname: 'audio', mimetype: 'audio/mpeg' }, a);
    expect(a).toHaveBeenCalledWith(null, true);

    const b = jest.fn();
    trackFileFilter(null, { fieldname: 'audio', mimetype: 'image/png' }, b);
    expect(b.mock.calls[0][1]).toBe(false);

    const c = jest.fn();
    trackFileFilter(null, { fieldname: 'cover', mimetype: 'audio/mpeg' }, c);
    expect(c.mock.calls[0][1]).toBe(false);
  });
});
