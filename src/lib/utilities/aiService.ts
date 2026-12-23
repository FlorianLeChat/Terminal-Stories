import type { Story } from "#lib/types/story.ts";
import { AiError } from "#lib/utilities/aiError.ts";
import { normalizeGeneratedStory } from "#lib/utilities/storyValidation.ts";
import type { AiErrorCode, AiGenerationParams, AiModelOption, AiSettings } from "#lib/types/ai.ts";

const API_URL = "https://api.anthropic.com/v1/messages";
const MODELS_URL = "https://api.anthropic.com/v1/models?limit=1000";
const API_VERSION = "2023-06-01";

/**
 * Output token ceiling. The model's thinking counts toward it as well as the
 * story, so it leaves room for both on the longest stories the form allows. A
 * request of this size has to be streamed to stay within the HTTP timeout.
 *
 * @author Claude
 */
const MAX_TOKENS = 64000;

/**
 * HTTP status matching each error type the API can send inside a stream, once
 * the response itself has already answered 200.
 *
 * @author Claude
 */
const STREAM_ERROR_STATUS: Record<string, number> = {
    api_error: 500,
    overloaded_error: 529,
    rate_limit_error: 429
};

/**
 * JSON Schema the API holds the story to (structured outputs). The meaning of
 * each field and the rules of the scene graph stay in the system prompt.
 *
 * @author Claude
 */
const STORY_SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: [ "title", "genre", "language", "universe", "description", "characters", "startScene", "scenes" ],
    properties: {
        title: { type: "string" },
        genre: { type: "string" },
        language: { type: "string" },
        universe: { type: "string" },
        description: { type: "string" },
        characters: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                required: [ "id", "name", "role" ],
                properties: {
                    id: { type: "string" },
                    name: { type: "string" },
                    role: { type: "string", enum: [ "protagonist", "antagonist", "ally", "npc", "narrator" ] }
                }
            }
        },
        startScene: { type: "string" },
        scenes: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                required: [ "id", "text", "choices" ],
                properties: {
                    id: { type: "string" },
                    speaker: { type: "string" },
                    text: {
                        type: "array",
                        items: {
                            anyOf: [
                                { type: "string" },
                                {
                                    type: "object",
                                    additionalProperties: false,
                                    required: [ "speaker", "text" ],
                                    properties: { speaker: { type: "string" }, text: { type: "string" } }
                                }
                            ]
                        }
                    },
                    isEnding: { type: "boolean" },
                    endingType: { type: "string", enum: [ "good", "bad", "neutral" ] },
                    choices: {
                        type: "array",
                        items: {
                            type: "object",
                            additionalProperties: false,
                            required: [ "id", "text", "action", "consequence", "nextScene" ],
                            properties: {
                                id: { type: "string" },
                                text: { type: "string" },
                                action: { type: "string" },
                                consequence: { type: "string" },
                                nextScene: { type: "string" }
                            }
                        }
                    }
                }
            }
        }
    }
};

/**
 * Builds the system prompt describing the exact story schema the model must
 * produce. The graph is requested with scenes as an array (more reliable to
 * generate than a keyed map); {@link normalizeGeneratedStory} converts it.
 *
 * @returns The system prompt string.
 * @author Claude
 */
const buildSystemPrompt = (): string =>
{
    return [
        "You generate self-contained, branching interactive fiction for a terminal-style reader.",
        "",
        "The story is a JSON object of this shape:",
        "{",
        "  \"title\": string,",
        "  \"genre\": string,",
        "  \"language\": string,",
        "  \"universe\": string,            // short name of the story world",
        "  \"description\": string,         // 1-2 sentence teaser",
        "  \"characters\": [ { \"id\": string, \"name\": string, \"role\": \"protagonist\"|\"antagonist\"|\"ally\"|\"npc\"|\"narrator\" } ],",
        "  \"startScene\": string,          // must equal one scene id",
        "  \"scenes\": [",
        "    {",
        "      \"id\": string,              // unique, kebab-case",
        "      \"speaker\": string,         // OPTIONAL: this scene's default speaker",
        "      \"text\": [ string | { \"speaker\": string, \"text\": string } ], // ordered lines: narration and dialogue",
        "      \"isEnding\": boolean,       // OPTIONAL: true for terminal scenes",
        "      \"endingType\": \"good\"|\"bad\"|\"neutral\", // OPTIONAL, only on endings",
        "      \"choices\": [",
        "        { \"id\": string, \"text\": string, \"action\": string, \"consequence\": string, \"nextScene\": string }",
        "      ]",
        "    }",
        "  ]",
        "}",
        "",
        "Rules:",
        "- A `text` entry is a plain string when the line is spoken by the scene's default speaker (its own `speaker`, or \"narrator\" if unset). Use the `{ speaker, text }` form only for a line whose speaker differs from that default.",
        "- Keep narration and dialogue in separate lines, never mix a narration clause and a quoted line in the same `text` entry.",
        "- Every choice.nextScene MUST reference an existing scene id.",
        "- Non-ending scenes have 2-3 choices; ending scenes have an empty choices array and isEnding=true.",
        "- Provide several distinct endings (good/bad/neutral) reachable from the start.",
        "- `action` is the player's gesture; `consequence` is what immediately follows. Keep both short.",
        "- Write ALL player-facing text (title, narration, choices, names...) in the requested language.",
        "- Make it atmospheric and coherent; avoid dead ends that are not flagged as endings.",
        "- Do not set yourself a word or line target for a scene's `text`. Let each scene run as long as its setting, action and dialogue need: the player only sees what you write, so any detail you leave out is lost to them."
    ].join( "\n" );
};

/**
 * Builds the user message describing the story to generate from the player's
 * parameters.
 *
 * @param params - The generation parameters.
 * @returns The user prompt string.
 * @author Claude
 */
const buildUserPrompt = ( params: AiGenerationParams ): string =>
{
    const premise = params.premise.trim() === "" ? "Surprise me with an original premise." : params.premise.trim();

    return [
        `Language: ${ params.language }`,
        `Genre: ${ params.genre }`,
        `Approximate number of scenes: ${ params.sceneCount }`,
        `Premise: ${ premise }`
    ].join( "\n" );
};

/**
 * Parses the story from the model's text output, which {@link STORY_SCHEMA}
 * holds to a single JSON object.
 *
 * @param text - The raw text returned by the model.
 * @returns The parsed JSON value.
 * @author Claude
 */
const parseStoryJson = ( text: string ): unknown =>
{
    try
    {
        return JSON.parse( text );
    }
    catch
    {
        throw new AiError( "invalid_json" );
    }
};

/**
 * Maps an HTTP error status from the Anthropic API to a machine-readable
 * {@link AiErrorCode}. The UI turns the code into a translatable message.
 *
 * @param status - The HTTP status code.
 * @returns The matching error code.
 * @author Claude
 */
const codeForStatus = ( status: number ): AiErrorCode =>
{
    if ( status === 401 ) return "auth";
    if ( status === 429 ) return "rate_limit";
    if ( status === 400 ) return "bad_request";

    return "api";
};

/** Minimal shape of one entry in the Models API response. */
interface ModelEntry {
    id: string;
    display_name?: string;
    created_at?: string;
}

/**
 * Fetches the list of models available to the user's key from the Anthropic
 * Models API, newest first. Used to populate the model picker dynamically;
 * callers fall back to a curated list when this fails.
 *
 * @param settings - The user's API key (the model field is ignored here).
 * @returns The available models as `{ id, label }` options.
 * @throws {AiError} With an {@link AiErrorCode} on network or API failures.
 * @author Claude
 */
export const listModels = async ( settings: AiSettings ): Promise<AiModelOption[]> =>
{
    let response: Response;

    try
    {
        response = await fetch( MODELS_URL, {
            method: "GET",
            headers: {
                "x-api-key": settings.apiKey,
                "anthropic-version": API_VERSION,
                "anthropic-dangerous-direct-browser-access": "true"
            }
        } );
    }
    catch
    {
        throw new AiError( "network" );
    }

    if ( !response.ok ) throw new AiError( codeForStatus( response.status ), response.status );

    const payload = ( await response.json() ) as { data?: ModelEntry[] };
    const entries = Array.isArray( payload.data ) ? payload.data : [];

    const sorted = [ ...entries ].sort( ( a, b ) => ( b.created_at ?? "" ).localeCompare( a.created_at ?? "" ) );

    return sorted.map( ( entry ) => ( { id: entry.id, label: entry.display_name ?? entry.id } ) );
};

/** Minimal shape of the Messages API stream events we rely on. */
interface StreamEvent {
    type: string;
    delta?: { type?: string; text?: string; stop_reason?: string | null };
    error?: { type?: string };
}

/** What a finished stream amounts to: its whole text and why it stopped. */
interface StreamResult {
    text: string;
    stopReason: string | null;
}

/**
 * Assembles the server-sent events of a finished Messages API stream. Event
 * types that carry neither text nor a stop reason (pings, thinking, unknown
 * ones) are skipped, as the API may add new ones.
 *
 * @param body - The complete body of the streamed response.
 * @returns The concatenated text and the stop reason.
 * @throws {AiError} With an {@link AiErrorCode} when the stream carries an error event.
 * @author Claude
 */
const readStream = ( body: string ): StreamResult =>
{
    const result: StreamResult = { text: "", stopReason: null };

    for ( const line of body.split( "\n" ) )
    {
        if ( !line.startsWith( "data:" ) ) continue;

        const event = JSON.parse( line.slice( "data:".length ) ) as StreamEvent;

        if ( event.type === "error" )
        {
            const status = STREAM_ERROR_STATUS[ event.error?.type ?? "" ] ?? 500;
            throw new AiError( codeForStatus( status ), status );
        }

        if ( event.delta?.type === "text_delta" ) result.text += event.delta.text ?? "";
        if ( event.type === "message_delta" ) result.stopReason = event.delta?.stop_reason ?? result.stopReason;
    }

    return result;
};

/**
 * Generates a complete, ephemeral interactive story by calling the Anthropic
 * Messages API directly from the browser with the user's own key. The result
 * is validated and normalized into a playable {@link Story}.
 *
 * @param params - The player's generation parameters.
 * @param settings - The user's API key and chosen model.
 * @param signal - Optional abort signal, to cancel the request in flight.
 * @returns The generated, validated story.
 * @throws {AiError} With an {@link AiErrorCode} on network, API, or invalid-output failures.
 * @author Claude
 */
export const generateStory = async ( params: AiGenerationParams, settings: AiSettings, signal?: AbortSignal ): Promise<Story> =>
{
    let response: Response;

    try
    {
        response = await fetch( API_URL, {
            signal,
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-api-key": settings.apiKey,
                "anthropic-version": API_VERSION,
                "anthropic-dangerous-direct-browser-access": "true"
            },
            body: JSON.stringify( {
                model: settings.model,
                stream: true,
                max_tokens: MAX_TOKENS,
                output_config: { format: { type: "json_schema", schema: STORY_SCHEMA } },
                system: buildSystemPrompt(),
                messages: [ { role: "user", content: buildUserPrompt( params ) } ]
            } )
        } );
    }
    catch
    {
        throw new AiError( "network" );
    }

    if ( !response.ok )
    {
        throw new AiError( codeForStatus( response.status ), response.status );
    }

    let body: string;

    try
    {
        body = await response.text();
    }
    catch
    {
        throw new AiError( "network" );
    }

    const { text, stopReason } = readStream( body );

    if ( stopReason === "refusal" ) throw new AiError( "refusal" );
    if ( stopReason === "max_tokens" ) throw new AiError( "truncated" );
    if ( stopReason === "schema_enforcement_failed" ) throw new AiError( "invalid_json" );
    if ( text.trim() === "" ) throw new AiError( "empty_response" );

    const parsed = parseStoryJson( text );

    return normalizeGeneratedStory( parsed );
};
