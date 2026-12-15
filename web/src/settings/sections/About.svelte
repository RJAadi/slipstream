<!--
  Settings → About: the version, where the data lives on the server and how
  big the database is, what is in it, and links.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { About } from '@slipstream/shared';
  import { api } from '../../lib/api.ts';
  import type { AppState } from '../../lib/state.svelte.ts';
  import Button from '../../ui/Button.svelte';
  import { count, sizeWords } from '../save.ts';

  interface Props {
    state: AppState;
  }

  let { state: app }: Props = $props();

  const LINKS = [
    { href: 'https://github.com/RJAadi/slipstream', label: 'Project repository' },
    { href: 'https://github.com/RJAadi/slipstream/blob/main/LICENSE', label: 'Licence: MIT' },
    { href: 'https://docs.ntfy.sh/', label: 'ntfy documentation' },
    { href: 'https://fonts.google.com/icons', label: 'Material Symbols' },
    { href: 'https://fluent2.microsoft.design/color', label: 'Fluent 2 colour' },
  ];

  let about = $state<About | null>(null);
  let loadFailed = $state(false);

  onMount(async () => {
    try {
      about = await api.about.get();
    } catch {
      loadFailed = true;
    }
  });

  async function copyDir() {
    if (!about) return;
    try {
      await navigator.clipboard.writeText(about.dataDir);
      app.toast('Data directory copied');
    } catch {
      app.toast('Couldn’t copy it here');
    }
  }
</script>

<section class="st-section" aria-labelledby="st-h-about">
  <div class="st-head">
    <h2 id="st-h-about">About</h2>
    <p>Slipstream: a self-hosted task board for one person, with its data on this server.</p>
  </div>

  {#if about}
    {@const c = about.counts}
    <div class="st-block">
      <dl class="st-facts">
        <dt>Version</dt>
        <dd class="ab-num">{about.version}</dd>
        <dt>Data directory</dt>
        <dd class="ab-dir">
          <code class="st-code">{about.dataDir}</code>
          {#if navigator.clipboard}
            <Button variant="text" icon="content_copy" small onclick={() => void copyDir()}>Copy</Button>
          {/if}
        </dd>
        <dt>Database</dt>
        <dd class="ab-num">{sizeWords(about.dbSizeBytes)}</dd>
      </dl>
    </div>

    <div class="st-block">
      <h3>What it holds</h3>
      <dl class="st-facts">
        <dt>Boards</dt>
        <dd class="ab-num">{count(c.boards, 'board')}</dd>
        <dt>On boards</dt>
        <dd class="ab-num">{count(c.tasks.onBoards, 'task')}</dd>
        <dt>Archive</dt>
        <dd class="ab-num">{count(c.tasks.archive, 'task')}</dd>
        <dt>Trash</dt>
        <dd class="ab-num">{count(c.tasks.trash, 'task')}</dd>
        <dt>Backups</dt>
        <dd class="ab-num">{count(c.backups, 'backup')}</dd>
      </dl>
    </div>
  {:else if loadFailed}
    <p class="st-hint err">Couldn’t load these details.</p>
  {/if}

  <div class="st-block">
    <h3>Links</h3>
    <ul class="ab-links">
      {#each LINKS as link (link.href)}
        <li><a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a></li>
      {/each}
    </ul>
  </div>
</section>

<style>
  .ab-num {
    font-variant-numeric: tabular-nums;
  }

  .ab-dir {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .ab-dir code {
    overflow-wrap: anywhere;
  }

  .ab-links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ab-links a {
    font: 500 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-ui);
    color: var(--md-sys-color-primary);
    text-underline-offset: 3px;
  }
</style>
