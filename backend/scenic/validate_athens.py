"""Compatibility entry point for the original Athens validation command."""

from .validate_city import examples_for, validate

EXAMPLES = examples_for("athens")

if __name__ == "__main__":
    validate("athens")
