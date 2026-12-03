# Rummy 3D — Implemented Features

- 10-card Rummy against AI with Stock/Discard draw, Set & Run meld validation, and deadwood calculation
- 3D felt table with clickable Stock, Discard, and fanned player hand
- Automatic discard-to-stock reshuffle and anti-immediate-rediscard rule
- Table Felt and Card Back customization (localStorage)
- Rules reference tab and hand sorting
- **Online P2P play**: choose `Online` in the Controls card (the `vs AI` / `Online` selector). One player hosts (gets a 6-character room code and a shareable invite link), the other joins by code or by opening the link. Traffic goes directly browser-to-browser over WebRTC (PeerJS cloud is only the handshake broker). The host plays first and is authoritative for the deck: it shuffles and deals, and the guest receives only its own 10 cards, the open discard and counts (opponent hand and stock are placeholders on the guest side). Drawing from the stock is request/response (the host answers with the single card), taking the discard is public, and melds and discards are public and validated on the receiving side (`isValidMeld`, turn order, ownership). When a hand ends the host reveals its remaining cards so both sides score identically (also for deck exhaustion; ties go to the host). **Next Hand** from either player makes the host deal again (scores carry over). Saving/lessons are not part of online play; disconnects are detected with a heartbeat and the table becomes read-only.
