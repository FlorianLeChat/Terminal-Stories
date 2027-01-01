<script lang="ts">
    import * as m from "#lib/locales/messages.js";
    import { reachableSceneIds, scenesWithBrokenChoice, type StoryFile } from "#lib";

    interface Props {
        /** The story draft being edited (read-only here). */
        draft: StoryFile;
        /** Id of the scene currently open in the scene form. */
        selectedSceneId: string;
        /** Opens the given scene in the scene form. */
        onselect: ( id: string ) => void;
        /** Appends a new scene to the draft. */
        onadd: () => void;
    }

    let { draft, selectedSceneId, onselect, onadd }: Props = $props();

    /** Scenes holding a choice whose target is missing, flagged with a warning. */
    let brokenIds = $derived( scenesWithBrokenChoice( draft.scenes ) );

    /** Scenes reachable from the start scene, used to flag orphaned scenes. */
    let reachableIds = $derived( reachableSceneIds( draft.scenes, draft.startScene ) );
</script>

<aside class="border border-terminal-dim/40 rounded px-2 py-2 sm:w-56 shrink-0" aria-labelledby="editor-scenes-title">
    <h3 id="editor-scenes-title" class="text-terminal-white text-base font-bold tracking-widest px-1 pb-2 select-none">{m.editor_scenes_legend()}</h3>

    <ul class="space-y-0.5 max-h-64 overflow-y-auto">
        {#each draft.scenes as scene ( scene.id )}
            {const isSelected = $derived( scene.id === selectedSceneId );}
            {const isStart = $derived( scene.id === draft.startScene );}
            {const isEnding = $derived( scene.isEnding === true || scene.choices.length === 0 );}
            {const isOrphan = $derived( !reachableIds.has( scene.id ) );}

            <li>
                <button
                    type="button"
                    class="w-full text-left px-2 py-1.5 rounded text-sm motion-safe:transition-colors motion-safe:duration-100 {isSelected
                        ? "bg-terminal-green/15 text-terminal-white"
                        : "text-terminal-dim hover:bg-terminal-white/5 hover:text-terminal-white"}"
                    aria-current={isSelected ? "true" : undefined}
                    onclick={() => onselect( scene.id )}
                >
                    <span class="flex items-center gap-1.5 flex-wrap">
                        <span class="min-w-0 truncate {isOrphan ? "text-terminal-dim italic" : ""}">{scene.id}</span>

                        {#if isStart}
                            <span class="text-terminal-cyan text-xs border border-terminal-cyan/40 rounded px-1 shrink-0">
                                {m.editor_scene_start_badge()}
                            </span>
                        {/if}

                        {#if isEnding}
                            <span class="text-terminal-green text-xs border border-terminal-green/40 rounded px-1 shrink-0">
                                {m.editor_scene_ending_badge()}
                            </span>
                        {/if}

                        {#if brokenIds.has( scene.id )}
                            <span class="text-terminal-amber text-xs shrink-0" title={m.editor_scene_broken_title()}>⚠</span>
                        {/if}

                        {#if isOrphan && !isStart}
                            <span class="text-terminal-amber text-xs shrink-0" title={m.editor_scene_orphan_title()}>⊘</span>
                        {/if}
                    </span>
                </button>
            </li>
        {/each}
    </ul>

    <button
        type="button"
        class="mt-2 w-full text-xs px-2 py-1 rounded border border-terminal-dim/40 text-terminal-dim hover:border-terminal-dim hover:text-terminal-white motion-safe:transition-colors motion-safe:duration-100"
        onclick={onadd}
    >
        {m.editor_scene_add()}
    </button>
</aside>
