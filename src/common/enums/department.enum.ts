/**
 * Departments a request can belong to and a reviewer can be assigned to.
 *
 * Modelled as a fixed list because the reviewer permission rules compare
 * departments directly, and a fixed list makes those comparisons total and
 * exhaustively testable. A production system with departments that change
 * would move this to its own table; that trade off is recorded in the README.
 */
export enum Department {
  FINANCE = 'FINANCE',
  OPERATIONS = 'OPERATIONS',
  TECHNOLOGY = 'TECHNOLOGY',
  HUMAN_RESOURCES = 'HUMAN_RESOURCES',
  LEGAL = 'LEGAL',
}
