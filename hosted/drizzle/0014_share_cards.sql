-- Share pictures (final round): a wallet keeps those of its last 20 shared games. This index finds a wallet's
-- pictures in order without reading every picture in the table.
CREATE INDEX share_cards_owner ON share_cards(address, created);
