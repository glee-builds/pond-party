// Settings shared by the whole app.

// The one outside connection: a relay that passes messages between the two devices in a room.
// It is the same relay Safari Sprint uses. It never reads the messages.
export const RELAY_URL = 'wss://safari-sprint-relay.glee-builds.workers.dev';

// Sent in the first message so a different game that lands in this room is turned away.
export const GAME_TAG = 'pond-party';
export const PROTOCOL = 1;

export const ANIMALS = ['frog', 'duck', 'turtle', 'fish', 'otter', 'dragonfly'];
export const GAMES = ['paint', 'berry', 'hockey'];

// The host steps the game this many times a second.
export const STEP_HZ = 30;

// "Go easy" slows that player's animal (and shrinks its hockey paddle) by this factor.
export const EASY_FACTOR = 0.7;

// 'versus': the two players play against each other. 'team': they play together against the crab.
export const MODES = ['versus', 'team'];
// Games that can be played in team mode. Hockey is versus only.
export const TEAM_GAMES = ['paint', 'berry'];
