import type { AnchorHTMLAttributes, MouseEvent } from 'react';

import { workflowHref } from '../routes';

/**
 * Stands in for bilo.dev's react-router `Link` and `useNavigate`, which this site does not have.
 *
 * Every page here is its own HTML file, so a link is a plain `<a>` and a full navigation. Between
 * two workflow pages, though, the title carousel slides the next title in from the side it was
 * picked from, as on bilo.dev, and a full load would lose that. So a plain click from one workflow
 * to another pushes the new path and lets `App` re-render from `popstate`; the link still works as
 * a link for a new tab, a modified click or a crawler.
 */
const WORKFLOW_PREFIX = workflowHref('');

export const navigate = (to: string): void => {
  const here = window.location.pathname;
  if (to.startsWith(WORKFLOW_PREFIX) && here.startsWith(WORKFLOW_PREFIX)) {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0 });
    return;
  }
  window.location.assign(to);
};

export const useNavigate = () => navigate;

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string };

export function Link({ to, onClick, ...rest }: LinkProps) {
  const onLinkClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!to.startsWith(WORKFLOW_PREFIX) || !window.location.pathname.startsWith(WORKFLOW_PREFIX)) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={onLinkClick} {...rest} />;
}
