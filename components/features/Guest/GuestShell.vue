<template>
  <main class="guest-shell">
    <nav aria-label="Navigasi tiket tamu"><NuxtLink to="/login">Masuk</NuxtLink><NuxtLink to="/buat-tiket">Buat tiket</NuxtLink></nav>
    <slot />
  </main>
</template>

<style>
.guest-shell { width: 100%; max-width: 48rem; margin: 0 auto; padding: 1rem 1rem 4rem; color: var(--color-foreground); overflow-wrap: anywhere; }
.guest-shell nav { display: flex; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem; }
.guest-shell h1 { font-size: clamp(1.5rem, 4vw, 2rem); font-weight: 700; margin-bottom: .5rem; }
.guest-shell h2 { font-size: 1.25rem; font-weight: 700; margin-bottom: .75rem; }
.guest-shell label { display: block; font-weight: 600; margin-bottom: .375rem; }
.guest-shell input:not([type=checkbox]), .guest-shell select, .guest-shell textarea { width: 100%; min-width: 0; min-height: 44px; border: 1px solid #64748b; border-radius: .375rem; background: var(--color-surface); color: var(--color-foreground); padding: .65rem; font-size: 1rem; }
.guest-shell button, .guest-shell a { min-height: 44px; display: inline-flex; align-items: center; justify-content: center; padding: .6rem .8rem; border-radius: .375rem; text-decoration: underline; }
.guest-shell button { border: 1px solid #64748b; text-decoration: none; }
.guest-shell button:disabled { opacity: .6; cursor: not-allowed; }
.guest-shell .guest-primary { background: #026bb1; color: #fff; border-color: #026bb1; font-weight: 600; }
.guest-shell :focus-visible { outline: 3px solid #026bb1; outline-offset: 3px; }
.guest-shell fieldset { min-width: 0; display: grid; gap: 1.25rem; }
.guest-shell .guest-panel { background: var(--color-surface); border: 1px solid #64748b; border-radius: .5rem; padding: 1rem; margin: 1.5rem 0; }
.guest-shell .guest-actions { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: 1rem; }
.guest-shell [role=alert] { padding: .75rem; border: 1px solid #64748b; margin: 1rem 0; }
.guest-shell .ProseMirror { min-height: 8rem; overflow-wrap: anywhere; }
.guest-shell .guest-editor button { min-width: 44px; }
.guest-shell .guest-editor .ProseMirror { font-size: 1rem; }
.guest-shell .guest-editor .ProseMirror:focus { outline: 3px solid #026bb1; outline-offset: -3px; }
@media (min-width: 640px) { .guest-shell { padding: 2rem 2rem 4rem; } .guest-shell .guest-panel { padding: 1.5rem; } }
</style>
