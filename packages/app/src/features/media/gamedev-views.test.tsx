import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@midnite/studio-feature-media-model/renderer', () => ({
  mediaModelTab: { id: 'model', label: 'Modeling', Component: () => <div>model-body</div> },
  mediaAnimationTab: { id: 'animation', label: 'Animations', Component: () => <div>animation-body</div> },
}));
vi.mock('@midnite/studio-feature-media-sprite/renderer', () => ({
  mediaSpriteTab: { id: 'sprite', label: 'Sprites', Component: () => <div>sprite-body</div> },
}));
vi.mock('@midnite/studio-feature-media-terrain/renderer', () => ({
  mediaTerrainTab: { id: 'terrain', label: 'Terrain', Component: () => <div>terrain-body</div> },
}));
vi.mock('@midnite/studio-feature-media-map/renderer', () => ({
  mediaMapTab: { id: 'map', label: 'Maps', Component: () => <div>map-body</div> },
}));
vi.mock('./media-view', () => ({
  StudioMediaTabHosts: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { AssetsView } from './assets-view';
import { EnvironmentsView } from './environments-view';
import { useGameDevModeStore } from './gamedev-mode-store';

afterEach(() => {
  cleanup();
  useGameDevModeStore.setState({ dimension: '2d' });
});

describe('GameDev Assets and Environments views', () => {
  it('renders Assets with Subjects and Animations tabs and switches Subjects between 2D and 3D', () => {
    render(<AssetsView />);
    expect(screen.getByRole('tab', { name: 'Subjects' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Animations' })).toBeTruthy();
    expect(screen.getByText('sprite-body')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '3d' }));
    expect(screen.getByText('model-body')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Animations' }));
    expect(screen.getByText('animation-body')).toBeTruthy();
  });

  it('renders Environments with Terrains and Maps tabs and the 2D/3D toggle', () => {
    render(<EnvironmentsView />);
    expect(screen.getByRole('tab', { name: 'Terrains' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Maps' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2d' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '3d' })).toBeTruthy();
    expect(screen.getByText('terrain-body')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Maps' }));
    expect(screen.getByText('map-body')).toBeTruthy();
  });
});
