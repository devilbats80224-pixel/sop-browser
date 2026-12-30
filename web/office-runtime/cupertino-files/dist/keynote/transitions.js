/**
 * Keynote transition vocabulary: the effect names the app shows, the
 * identifiers it writes, the direction codes, and the per-effect
 * parameter block.
 *
 * The name table is the `transition effects` enumeration of Keynote's
 * scripting dictionary, where each enumerator carries the wire identifier
 * as its `cocoa string-value`. The pairing is the app's own and is not
 * derivable from the names: `apple:revolve` is "flip", `apple:ca-revolve`
 * is "object revolve", `apple:bounce` is "drop". Regenerate against an
 * installed Keynote with `npm run harvest:transitions -- /Applications/Keynote.app`
 * (`--check` compares without writing); a new release means a new run.
 *
 * Provenance: measured by iwork-rs (zebra-pig/iwork-rs, `src/keynote.rs`)
 * against Keynote 15.3.1, which set all 44 effects from a script and had
 * Keynote read each back; not yet re-harvested here (docs/BLOCKERS.md).
 */
import { HARVESTED_TRANSITION_EFFECTS } from "./transition-effects.generated.js";
import { measuredEnum } from "../proto/fields.js";
/**
 * Every transition effect Keynote offers, in the dictionary's order, which
 * is the Animate inspector's: the text-and-object effects, then the object
 * effects, then the slide effects. The rows live in
 * `transition-effects.generated.ts`, written by the harvest script.
 */
export const TRANSITION_EFFECTS = HARVESTED_TRANSITION_EFFECTS;
const BY_NAME = new Map(TRANSITION_EFFECTS.map((e) => [e.name, e.identifier]));
const BY_IDENTIFIER = new Map(TRANSITION_EFFECTS.map((e) => [e.identifier, e.name]));
/** The inspector's name for an effect identifier, or undefined for one the table lacks. */
export function transitionEffectName(identifier) {
    return BY_IDENTIFIER.get(identifier);
}
/**
 * The wire identifier for an effect, given either its inspector name
 * (case-insensitive) or an identifier already in the table. Returns
 * undefined for anything else, so a caller can refuse rather than write
 * a string the app will not play.
 */
export function transitionEffectIdentifier(nameOrIdentifier) {
    if (BY_IDENTIFIER.has(nameOrIdentifier))
        return nameOrIdentifier;
    return BY_NAME.get(nameOrIdentifier.trim().toLowerCase());
}
/**
 * `KN.AnimationAttributesArchive.direction` for a transition.
 *
 * Keynote's own writer leaves the field absent for every effect set
 * through the inspector or the dictionary, and absent reads as 0, the
 * effect's default. The named values are what Keynote's PowerPoint
 * importer writes when a `<p:transition>` carries a direction, read back
 * from the saved deck, and are the same across push, wipe, move in and
 * blinds (iwork-rs, `scripts/transition-direction-probe.sh`).
 */
export const TransitionDirection = measuredEnum("KN.AnimationAttributesArchive.direction", {
    DEFAULT: 0,
    LEFT_TO_RIGHT: 11,
    RIGHT_TO_LEFT: 12,
    TOP_TO_BOTTOM: 13,
    BOTTOM_TO_TOP: 14,
    TOP_LEFT_TO_BOTTOM_RIGHT: 21,
    TOP_RIGHT_TO_BOTTOM_LEFT: 22,
    BOTTOM_LEFT_TO_TOP_RIGHT: 23,
    BOTTOM_RIGHT_TO_TOP_LEFT: 24,
}, "read back from decks Keynote 15.3.1 saved after importing PowerPoint files whose <p:transition> carried a direction (iwork-rs, scripts/transition-direction-probe.sh); not yet re-measured here, K19 is the rung");
const DIRECTION_NAMES = {
    0: "the effect's default",
    11: "left to right",
    12: "right to left",
    13: "top to bottom",
    14: "bottom to top",
    21: "top left to bottom right",
    22: "top right to bottom left",
    23: "bottom left to top right",
    24: "bottom right to top left",
};
/** A readable name for a direction code; unknown codes render as their number. */
export function transitionDirectionName(direction) {
    if (direction === undefined)
        return DIRECTION_NAMES[0];
    return DIRECTION_NAMES[direction] ?? `direction ${direction}`;
}
//# sourceMappingURL=transitions.js.map