import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const auth = vi.hoisted(() => ({
  user: { id: 'u1', name: 'Ana', avatarUrl: '/media/avatar-de-ana' },
  token: 'tok',
  isArtist: true,
}));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));

const api = vi.hoisted(() => ({ uploadBeat: vi.fn() }));
vi.mock('@/services/api', () => api);

import UploadBeatModal from './UploadBeatModal';

const COVER_ACCEPT = 'image/jpeg,image/png,image/webp';
const coverInput = () => document.querySelector(`input[accept="${COVER_ACCEPT}"]`) as HTMLInputElement;
const audioInput = () => document.querySelector('input[accept*=".mp3"]') as HTMLInputElement;

function setup() {
  const onSuccess = vi.fn();
  render(<UploadBeatModal isOpen onClose={vi.fn()} onSuccess={onSuccess} />);
  return { onSuccess };
}

beforeEach(() => {
  api.uploadBeat.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

describe('UploadBeatModal: portada', () => {
  it('el selector de portada solo ofrece JPG, PNG y WEBP', () => {
    setup();
    expect(coverInput()).toBeInTheDocument();
  });

  it('una portada compatible se acepta y se muestra su nombre', async () => {
    setup();
    fireEvent.change(coverInput(), { target: { files: [new File([new Uint8Array(500)], 'portada.png', { type: 'image/png' })] } });
    expect(await screen.findByText('portada.png')).toBeInTheDocument();
  });

  it('un formato no compatible (HEIC) se explica y no se agrega', async () => {
    setup();
    fireEvent.change(coverInput(), { target: { files: [new File([new Uint8Array(500)], 'foto.heic', { type: 'image/heic' })] } });
    expect(await screen.findByText(/Formato de imagen no compatible/)).toBeInTheDocument();
    expect(screen.queryByText('foto.heic')).not.toBeInTheDocument();
  });

  it('al publicar envía la portada elegida y NO manda el avatar como portada', async () => {
    api.uploadBeat.mockResolvedValue({ id: 't1', title: 'Mi beat' });
    const { onSuccess } = setup();
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText('Ej. Midnight Dreams'), 'Mi beat');
    fireEvent.change(audioInput(), { target: { files: [new File([new Uint8Array(1000)], 'beat.mp3', { type: 'audio/mpeg' })] } });
    const cover = new File([new Uint8Array(500)], 'portada.png', { type: 'image/png' });
    fireEvent.change(coverInput(), { target: { files: [cover] } });
    await screen.findByText('portada.png');

    await user.click(screen.getByRole('button', { name: /Publicar Beat/ }));
    await waitFor(() => expect(api.uploadBeat).toHaveBeenCalled());

    const form = api.uploadBeat.mock.calls[0][0] as FormData;
    expect(form.get('cover')).toBeInstanceOf(File);
    expect((form.get('cover') as File).name).toBe('portada.png');
    expect(form.has('coverUrl')).toBe(false);
    expect(api.uploadBeat.mock.calls[0][1]).toBe('tok');
    await waitFor(() => expect(onSuccess).toHaveBeenCalled(), { timeout: 3000 });
  });

  it('sin portada propia no envía ninguna (el servidor usa el avatar actual)', async () => {
    api.uploadBeat.mockResolvedValue({ id: 't2', title: 'Sin portada' });
    setup();
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText('Ej. Midnight Dreams'), 'Sin portada');
    fireEvent.change(audioInput(), { target: { files: [new File([new Uint8Array(1000)], 'beat.mp3', { type: 'audio/mpeg' })] } });
    await user.click(screen.getByRole('button', { name: /Publicar Beat/ }));
    await waitFor(() => expect(api.uploadBeat).toHaveBeenCalled());
    const form = api.uploadBeat.mock.calls[0][0] as FormData;
    expect(form.has('cover')).toBe(false);
    expect(form.has('coverUrl')).toBe(false);
  });
});
