import { PayloadTooLargeException } from '@nestjs/common';
import {
  FILE_TOO_LARGE_MESSAGE,
  PayloadTooLargeFilter,
} from './payload-too-large.filter';

function run(exception: PayloadTooLargeException) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host: any = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  };
  new PayloadTooLargeFilter().catch(exception, host);
  return { status, json };
}

describe('PayloadTooLargeFilter', () => {
  it('traduce el "File too large" de multer', () => {
    const { status, json } = run(
      new PayloadTooLargeException('File too large'),
    );
    expect(status).toHaveBeenCalledWith(413);
    expect(json.mock.calls[0][0].message).toBe(FILE_TOO_LARGE_MESSAGE);
    expect(json.mock.calls[0][0].statusCode).toBe(413);
  });

  it('el mensaje dice cuál es el máximo', () => {
    expect(FILE_TOO_LARGE_MESSAGE).toMatch(/10 MB/);
    expect(FILE_TOO_LARGE_MESSAGE).toMatch(/100 MB/);
  });

  it('deja intactos los otros mensajes 413', () => {
    const { json } = run(new PayloadTooLargeException('Cuerpo muy grande'));
    expect(json.mock.calls[0][0].message).toBe('Cuerpo muy grande');
  });
});
