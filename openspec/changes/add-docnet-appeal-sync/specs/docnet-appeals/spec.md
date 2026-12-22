# Spec Delta

## ADDED Requirements

### Requirement: Listing appeals from a position

A caller SHALL be able to list, given a limit, the appeals modified at exactly a given time with an ID above a given
ID, ordered by ID; and the appeals modified after a given time, ordered by modification time and then ID. Each appeal
SHALL carry the same fields as in the newest-first listing.

#### Scenario: Same modification time

- **GIVEN** appeals with IDs 10, 20 and 30 were all modified at time T
- **WHEN** a caller lists appeals modified at T with an ID above 10 and limit 5
- **THEN** the caller gets the appeals with IDs 20 and 30, in that order

#### Scenario: Later modification time

- **GIVEN** appeals were modified at times T, T plus 1 second and T plus 2 seconds
- **WHEN** a caller lists appeals modified after T with limit 5
- **THEN** the caller gets the two later appeals, oldest first
