'use client';

import { useEffect } from 'react';
import { FlowDone } from '@/components/flow-done';

/** The finish line of a new sweep, like a sent cleanup: the bug celebration once, then a clean link. */
export function SweepShared({ street }: { street: string }) {
  useEffect(() => {
    // Drop ?shared=1 so a refresh or a copied link doesn't celebrate again.
    const url = new URL(window.location.href);
    url.searchParams.delete('shared');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, []);
  return <FlowDone bug="centipede" title="Sweep shared!">Thanks for cleaning up {street}.</FlowDone>;
}
