# Rummy 3D — Backlog & Future Improvements

Prioritized by player value:

- **[High]** Allow laying off cards onto existing table melds
- **[High]** Add Gin Rummy Knock / Gin / Undercut scoring mode
- **[Medium]** Add smooth 3D card deal and draw animations
- **[Low]** Add multi-hand match to 100 points
- **[High]** Online: TURN relay fallback for strict NATs/corporate networks (today only STUN is used)
- **[High]** Online (known limitation): the host shuffles and therefore knows the guest's hand and the stock order, and the guest cannot verify that the host really holds the cards it melds/discards. A mental-poker / commit-and-reveal deck (commit to the shuffled deck, reveal per draw) would remove the host's advantage and let the guest verify the host's hand at the end
- **[Medium]** Online: reconnect/resume after a dropped connection (host re-sends the guest's hand, discard pile, table melds, counts and scores)
- **[Medium]** Online: alternate who plays first each hand and offer a rematch with swapped seats (today the host always starts)
- **[Medium]** Online: allow laying off cards onto table melds once the single-player backlog item exists (needs a new public `layoff` message)
- **[Low]** Online: in-game chat/emotes, spectator links, turn timer
- **[Medium]** Online/LAN: installable offline build (PWA service worker) so a LAN game works without internet once the page is cached
- **[Low]** Online/LAN: automatic nearby-player discovery via an optional tiny local relay app (browsers cannot broadcast or listen on LAN sockets)
- **[Low]** Online/LAN: optional TURN/relay fallback when direct local candidates are blocked (mDNS-hiding or isolated Wi-Fi)
- **[Medium]** Sound: music/ambience bed and a volume slider (today: one global mute)
- **[Low]** Focus mode: remember the dock collapsed state and allow picking which controls stay in the dock
- **[Low]** Sound: optional haptics (vibration) on mobile for hits, captures and dice
