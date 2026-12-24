export const moduleConfig = {
  "manifestVersion": 1,
  "version": "0.1.0",
  "requires": {
    "kernel.lifecycle": "^1.1.0",
    "web.pages": "^1.0.0"
  },
  "optional": {
    "notify.delivery": "^1.0.0"
  },
  "name": "remind",
  "description": "提醒：在用户指定的时间（一次、每天、每周或间隔）通知用户一段文字。",
  "entry": "index.ts",
  "keepAlive": true,
  "register": true,
  "registrationKeys": {
    "web.page-set": [
      "main",
      "sidebar"
    ]
  },
  "effects": [],
  "uses": [
    "notify.send",
    "web.page-set"
  ],
  "tools": [
    {
      "name": "create",
      "description": "Create a one-time or recurring reminder. Repeating the same rule, text, label, cutoff and timezone returns the same reminder key.",
      "idempotent": true,
      "parameters": {
        "type": "object",
        "required": [
          "rule",
          "text",
          "label"
        ],
        "properties": {
          "rule": {
            "description": "Schedule rule. Use one of the structured objects.",
            "anyOf": [
              {
                "type": "object",
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "at"
                    ]
                  },
                  "at": {
                    "type": "string",
                    "description": "Future ISO 8601 date-time with an explicit UTC offset, such as 2027-01-15T09:00:00+08:00. Z is accepted for UTC."
                  }
                },
                "required": [
                  "kind",
                  "at"
                ],
                "additionalProperties": false
              },
              {
                "type": "object",
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "daily"
                    ]
                  },
                  "time": {
                    "type": "string",
                    "description": "Local time in 24-hour HH:mm format, from 00:00 to 23:59."
                  }
                },
                "required": [
                  "kind",
                  "time"
                ],
                "additionalProperties": false
              },
              {
                "type": "object",
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "weekly"
                    ]
                  },
                  "days": {
                    "type": "array",
                    "description": "One to seven weekdays. Sunday is 0 and Saturday is 6.",
                    "items": {
                      "type": "integer",
                      "minimum": 0,
                      "maximum": 6
                    }
                  },
                  "time": {
                    "type": "string",
                    "description": "Local time in 24-hour HH:mm format, from 00:00 to 23:59."
                  }
                },
                "required": [
                  "kind",
                  "days",
                  "time"
                ],
                "additionalProperties": false
              },
              {
                "type": "object",
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "every"
                    ]
                  },
                  "minutes": {
                    "type": "integer",
                    "minimum": 5,
                    "maximum": 10080,
                    "description": "Elapsed minutes between reminders."
                  }
                },
                "required": [
                  "kind",
                  "minutes"
                ],
                "additionalProperties": false
              },
              {
                "type": "string",
                "description": "Legacy JSON serialization of a schedule rule."
              }
            ]
          },
          "text": {
            "type": "string",
            "description": "What the user is reminded of."
          },
          "label": {
            "type": "string",
            "description": "Short title in the user's language."
          },
          "until": {
            "type": "string",
            "description": "Optional inclusive cutoff as an ISO 8601 date-time with an explicit UTC offset or Z. Must be at or after the first occurrence."
          },
          "timezone": {
            "type": "string",
            "description": "IANA time zone for daily or weekly local times, such as Asia/Shanghai. Defaults to the host time zone."
          }
        }
      },
      "output": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string"
          },
          "nextAt": {
            "type": [
              "string",
              "null"
            ]
          },
          "status": {
            "type": [
              "string",
              "null"
            ]
          }
        },
        "required": [
          "key",
          "nextAt",
          "status"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "list",
      "description": "List reminders; upcoming defaults to 20 active reminders. For more results pass nextOffset as offset.",
      "idempotent": true,
      "parameters": {
        "type": "object",
        "properties": {
          "upcoming": {
            "type": "boolean"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          },
          "offset": {
            "type": "integer",
            "minimum": 0
          }
        }
      },
      "output": {
        "type": "object",
        "properties": {
          "nextOffset": {
            "type": "integer"
          },
          "reminders": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string"
                },
                "label": {
                  "type": [
                    "string",
                    "null"
                  ]
                },
                "text": {
                  "type": "string"
                },
                "rule": {
                  "type": "object"
                },
                "status": {
                  "type": "string"
                },
                "nextAt": {
                  "type": [
                    "string",
                    "null"
                  ]
                }
              },
              "required": [
                "key",
                "label",
                "text",
                "rule",
                "status",
                "nextAt"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "reminders"
        ],
        "additionalProperties": false
      }
    },
    {
      "name": "cancel",
      "description": "Cancel the reminder with that key; { cancelled: false } when there is none.",
      "idempotent": true,
      "parameters": {
        "type": "object",
        "required": [
          "key"
        ],
        "properties": {
          "key": {
            "type": "string"
          }
        }
      },
      "output": {
        "type": "object",
        "properties": {
          "cancelled": {
            "type": "boolean"
          }
        },
        "required": [
          "cancelled"
        ],
        "additionalProperties": false
      }
    }
  ],
  "data": {
    "schema": 2
  },
  "tests": [
    "test.ts"
  ],
  "admin": false,
  "metadata": {
    "schema": 1,
    "title": "Reminders",
    "titleZh": "提醒",
    "description": "创建一次性或重复提醒。",
    "descriptionEn": "Schedule one-time or repeating reminders.",
    "category": "Productivity",
    "categoryZh": "效率工具",
    "icon": "clock"
  }
};
