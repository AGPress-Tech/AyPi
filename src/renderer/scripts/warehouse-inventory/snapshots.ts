// Snapshot copies preserve the existing field-specific clone depth. No I/O or renderer state.
type SnapshotRecord = Record<string, any>;

export function cloneUnloadZoneUnits(units: SnapshotRecord[] = []) {
    return (units || []).map((item) => ({
        ...item,
        tags: [...(item.tags || [])],
        originalLocations: [...(item.originalLocations || [])],
    }));
}

export function cloneWarehouseRows(rows: SnapshotRecord[]) {
    return (rows || []).map((item) => ({
        ...item,
        tags: [...(item.tags || [])],
    }));
}

export function cloneMovementRequests(requests: SnapshotRecord[]) {
    return (requests || []).map((request) => ({
        ...request,
        sourceIds: [...(request.sourceIds || [])],
    }));
}

export function cloneWarehouseMovement(movement: SnapshotRecord) {
    return {
        ...movement,
        actor: movement.actor ? { ...movement.actor } : null,
        stagingUnitsBefore: cloneUnloadZoneUnits(
            movement.stagingUnitsBefore || [],
        ),
        requests: cloneMovementRequests(movement.requests),
        lines: (movement.lines || []).map((line) => ({
            ...line,
            locations: [...(line.locations || [])],
        })),
        operationalSteps: (movement.operationalSteps || []).map((step) => ({
            ...step,
            from: [...(step.from || [])],
            to: [...(step.to || [])],
            units: (step.units || []).map((unit) => ({ ...unit })),
        })),
        beforeState: cloneWarehouseRows(movement.beforeState),
        afterState: cloneWarehouseRows(movement.afterState),
        changes: movement.changes
            ? {
                  loaded: (movement.changes.loaded || []).map((entry) => ({
                      ...entry,
                      from: [...(entry.from || [])],
                      to: [...(entry.to || [])],
                  })),
                  unloaded: (movement.changes.unloaded || []).map((entry) => ({
                      ...entry,
                      from: [...(entry.from || [])],
                      to: [...(entry.to || [])],
                  })),
                  shifted: (movement.changes.shifted || []).map((entry) => ({
                      ...entry,
                      from: [...(entry.from || [])],
                      to: [...(entry.to || [])],
                  })),
                  adjusted: (movement.changes.adjusted || []).map((entry) => ({
                      ...entry,
                  })),
              }
            : null,
    };
}
