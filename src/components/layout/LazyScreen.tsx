import React, { useEffect, useState } from 'react';
import { START_COMMAND } from '../../utils/startCommand';
import { Button } from '../ui/DataTableControls';
import { isLoaded, loadScreen, getScreen, type LazyRoute } from './screens';

/** Kept for this tab: a page that opens itself again only does it once. */
const RELOADED = 'finance_hub_screen_reloaded';

/** An update replaces the files of the screens: the page already open asks for one that is gone. */
async function reloadOnce(): Promise<boolean> {
  if (window.sessionStorage.getItem(RELOADED)) return false;
  // With the server off, opening again would lose what is on screen
  const isUp = await fetch('/', { method: 'HEAD', cache: 'no-store' }).then((res) => res.ok, () => false);
  if (!isUp) return false;
  window.sessionStorage.setItem(RELOADED, '1');
  window.location.reload();
  return true;
}

/** A screen whose code comes when it is first needed. Usually it is already here: see `preloadScreens`. */
export function LazyScreen({ route }: { route: LazyRoute }) {
  const [, setLoaded] = useState(() => isLoaded(route));
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    // It may have arrived in the background after this was drawn and before this line
    if (isLoaded(route)) {
      setLoaded(true);
      return;
    }
    let isHere = true;
    loadScreen(route).then(
      () => {
        window.sessionStorage.removeItem(RELOADED);
        if (isHere) setLoaded(true);
      },
      async () => {
        if (!(await reloadOnce()) && isHere) setHasFailed(true);
      }
    );
    return () => {
      isHere = false;
    };
  }, [route]);

  const Screen = getScreen(route);
  if (Screen) return <Screen />;
  if (!hasFailed) return <div aria-busy="true" className="min-h-[60vh]" />;
  return (
    <div data-ref="GER-23" data-testid="screen-failed" role="alert" className="max-w-2xl space-y-4 py-10">
      <p className="text-lg text-[var(--text-primary)]">Não foi possível abrir esta tela.</p>
      <p className="text-[var(--text-secondary)]">
        Se o app foi fechado no terminal, abra de novo com {START_COMMAND}. Seus dados continuam salvos.
      </p>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Tentar de novo
      </Button>
    </div>
  );
}
