import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SITE_APPS } from '../../apps/catalog';

import { HeroReel } from './hero-reel';

const reel = () => (
  <HeroReel src="video/clip.mp4" poster="video/clip.jpg" label="A clip, with sound." playLabel="Watch the clip" />
);

describe('HeroReel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the poster and loads nothing else until asked', () => {
    render(reel());
    const video = screen.getByTestId('hero-reel-video') as HTMLVideoElement;
    expect(video.getAttribute('poster')).toBe('/video/clip.jpg');
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.controls).toBe(false);
  });

  it('turns the sound on, plays and goes fullscreen on one click', () => {
    const fullscreen = vi.fn(() => Promise.resolve());
    const play = vi.fn(() => Promise.resolve());
    Object.defineProperty(HTMLMediaElement.prototype, 'requestFullscreen', { configurable: true, value: fullscreen });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);

    render(reel());
    const video = screen.getByTestId('hero-reel-video') as HTMLVideoElement;
    video.muted = true;
    fireEvent.click(screen.getByRole('button', { name: 'Watch the clip' }));

    expect(video.muted).toBe(false);
    expect(fullscreen).toHaveBeenCalledOnce();
    expect(play).toHaveBeenCalledOnce();
    // Once started the native controls take over, and the overlay is gone.
    expect(video.controls).toBe(true);
    expect(screen.queryByRole('button', { name: 'Watch the clip' })).toBeNull();
    delete (HTMLMediaElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
  });

  it('belts every app’s icon past once for assistive tech, linking to its slide', () => {
    render(reel());
    const belt = screen.getByRole('navigation', { name: 'The apps' });
    const links = within(belt).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(SITE_APPS.map((app) => `/apps/#${app.id}`));
    // The second copy, which makes the loop seamless, is there but hidden and out of the tab order.
    const all = within(belt).getAllByRole('link', { hidden: true });
    expect(all).toHaveLength(SITE_APPS.length * 2);
    expect(all.slice(SITE_APPS.length).every((link) => link.tabIndex === -1)).toBe(true);
  });
});
