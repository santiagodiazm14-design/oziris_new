import React from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ImageWithFallback from './ImageWithFallback';

describe('ImageWithFallback', () => {
  it('muestra la imagen si hay URL', () => {
    render(<ImageWithFallback src="/media/abc" alt="Avatar" className="x" />);
    expect(screen.getByRole('img', { name: 'Avatar' })).toHaveAttribute('src', '/media/abc');
  });

  it('sin URL muestra el respaldo', () => {
    render(<ImageWithFallback src={null} alt="Avatar" fallback={<span>Inicial</span>} />);
    expect(screen.getByText('Inicial')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('si el archivo ya no existe, cambia al respaldo en lugar de la imagen rota', () => {
    render(<ImageWithFallback src="/uploads/perdida.png" alt="Avatar" fallback={<span>Inicial</span>} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText('Inicial')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('si se sube otra imagen, vuelve a intentar cargarla', () => {
    const { rerender } = render(<ImageWithFallback src="/uploads/vieja.png" alt="Avatar" fallback={<span>Inicial</span>} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText('Inicial')).toBeInTheDocument();
    rerender(<ImageWithFallback src="/media/nueva" alt="Avatar" fallback={<span>Inicial</span>} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', '/media/nueva');
  });

  it('sin respaldo propio usa un marcador neutro', () => {
    const { container } = render(<ImageWithFallback src={undefined} className="w-10 h-10" />);
    expect(container.querySelector('[aria-hidden="true"]')).toHaveClass('w-10');
  });
});
