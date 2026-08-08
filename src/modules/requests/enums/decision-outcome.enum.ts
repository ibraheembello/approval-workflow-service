/**
 * The three outcomes a reviewer can choose when deciding a request.
 *
 * Kept separate from RequestStatus on purpose. An outcome is what the reviewer
 * asks for; a status is what the request becomes. Collapsing the two would let
 * a client put a request into any state by naming it directly, rather than by
 * requesting a decision the state machine has to agree to.
 */
export enum DecisionOutcome {
  APPROVE = 'APPROVE',
  REJECT = 'REJECT',
  RETURN = 'RETURN',
}
