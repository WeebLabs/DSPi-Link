/*
 * link_policy.h - which role may send which command (Link spec 6.3 and 9.3).
 *
 * The classes come from the shared policy/commands.json, keyed by 16-bit
 * command ID and turned into C by tools/gen_policy.py. A command the table
 * does not list is config, so a new firmware command is admin-only until
 * classified (Link spec 10.7).
 *
 * Portable: no ESP-IDF headers. Every function only reads constant data, so
 * any task may call them; on the bridge it is the hub task.
 */

#ifndef LINK_POLICY_H
#define LINK_POLICY_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* A command's class. CONFIG is zero so that a row missing from the
 * generated table is the strictest class. */
typedef enum {
    LINK_CLASS_CONFIG = 0,
    LINK_CLASS_CONTROL = 1,
    LINK_CLASS_READ = 2,
} link_class_t;

/* A session's role (Link spec 6.3). */
typedef enum {
    LINK_ROLE_VIEWER,
    LINK_ROLE_CONTROL,
    LINK_ROLE_ADMIN,
} link_role_t;

/* The class of command `id`, (page << 8) | command, sent in one direction,
 * from the generated table (link_policy_table.h, private to this
 * component). Never call it with a bRequest alone: different pages reuse
 * the same command numbers. */
link_class_t link_policy_class(uint16_t id, bool is_get);

/* The class of one whole request: the table's, except that a bulk SET whose
 * device flag is on is config, because it can rewire the board (Link spec
 * 6.3). `value` is wValue; `payload` holds `length` bytes, or is NULL. */
link_class_t link_policy_request_class(uint16_t id, bool is_get, uint16_t value,
                                       const uint8_t *payload, size_t length);

/* The command ID a request names: the page from the high byte of wIndex and
 * the command number from bRequest (Link spec 8.2). */
static inline uint16_t link_policy_command_id(uint8_t request, uint16_t index)
{
    return (uint16_t)((index & 0xFF00) | request);
}

/* True when `role` may send a command of `class_`: a viewer reads, control
 * also controls, and admin may do anything. */
bool link_policy_role_allows(link_role_t role, link_class_t class_);

/* The role's name on the wire: "viewer", "control" or "admin", or
 * "unknown" for a value outside link_role_t. */
const char *link_policy_role_name(link_role_t role);

#endif /* LINK_POLICY_H */
