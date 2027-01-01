import type { Attachment } from "svelte/attachments";

/**
 * Svelte attachment that hides an `<img>` whose source fails to load, so a missing
 * icon leaves a clean gap instead of the browser's broken-image glyph.
 *
 * @param node - The image element to guard.
 * @returns The teardown removing the listener.
 * @author Claude
 */
export const hideOnError: Attachment<HTMLImageElement> = ( node ) =>
{
    const hide = () =>
    {
        node.style.visibility = "hidden";
    };

    node.addEventListener( "error", hide );

    return () =>
    {
        node.removeEventListener( "error", hide );
    };
};
