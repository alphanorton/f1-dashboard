// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SeoManager } from './seo';

describe('SeoManager', () => {
  it('updates title, description, and canonical link for known routes and driver comparison', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="description" content="Default" />
      <meta property="og:title" content="" />
      <meta property="og:description" content="" />
      <meta property="og:url" content="" />
      <meta name="twitter:title" content="" />
      <meta name="twitter:description" content="" />
      <meta name="robots" content="index, follow" />
      <link rel="canonical" href="https://example.com/" />
    `;

    render(
      <MemoryRouter initialEntries={['/standings?tab=comparison&d1=ver&d2=nor']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('VER vs NOR');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('d1=VER&d2=NOR');
  });

  it('sets noindex, nofollow for unknown routes', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="index, follow" />
      <meta property="og:url" content="https://f1-dashboard-taupe.vercel.app/" />
      <link rel="canonical" href="https://f1-dashboard-taupe.vercel.app/" />
    `;

    render(
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('Page Not Found');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.querySelector('meta[property="og:url"]')).toBeNull();
  });

  it('keeps /settings noindex, nofollow after JS runs', () => {
    document.head.innerHTML = `
      <title>Default</title>
      <meta name="robots" content="noindex, nofollow" />
      <link rel="canonical" href="https://f1-dashboard-taupe.vercel.app/settings" />
    `;

    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SeoManager />
      </MemoryRouter>,
    );

    expect(document.title).toContain('Dashboard Settings');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
  });
});
