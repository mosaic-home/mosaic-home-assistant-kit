# @mosaic-home/cards

Turns Home Assistant Assist tool results into typed reply cards (forecast, media, timeline, travel, links, status,
progress, history, checklist, facts, map, entities), independent of any UI. Cards are worked out from what the
agent's tools returned, never asked from the agent.

Part of the [Mosaic Home Assistant kit](https://github.com/mosaic-home/mosaic-home-assistant-kit).

## Install

```sh
npm install @mosaic-home/cards
```

## Use

```ts
import { cardsFromTools, encodeCards, decodeCards, type CardLookup } from '@mosaic-home/cards';

// What you know about the home, so entity ids and names can become cards.
const lookup: CardLookup = {
  deviceOf: () => undefined,
  entitiesNamed: () => [],
  deviceSize: () => 0,
  locationOf: () => null,
};

const cards = cardsFromTools([{ name: 'weather', result: { now: { condition: 'Sunny', temperature: 20 } } }], lookup, 'It is sunny.');
const stored = encodeCards(cards); // compact JSON, read back with decodeCards
```
