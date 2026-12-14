'use client';

export function openNexaWithPrompt(prompt: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('sf:open-nexa', { detail: { prompt } }));
}
