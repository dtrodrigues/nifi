/*
 * Licensed to the Apache Software Foundation (ASF) under one or more
 * contributor license agreements.  See the NOTICE file distributed with
 * this work for additional information regarding copyright ownership.
 * The ASF licenses this file to You under the Apache License, Version 2.0
 * (the "License"); you may not use this file except in compliance with
 * the License.  You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EventEmitter } from '@angular/core';

import { LineageComponent } from './lineage.component';
import { Lineage, LineageLink, LineageNode, LineageRequest } from '../../../../state/lineage';
import { ContextMenuItemDefinition } from '../../../../../../ui/common/context-menu/context-menu.component';

describe('LineageComponent', () => {
    let component: LineageComponent;
    let fixture: ComponentFixture<LineageComponent>;
    let submittedQueries: LineageRequest[];

    beforeAll(() => {
        // happy-dom does not implement SVGTransformList.consolidate which d3 requires when
        // transitioning transform attributes, a null return is treated as the identity transform
        const svgTransformList: any = document.createElementNS('http://www.w3.org/2000/svg', 'g').transform.baseVal;
        if (typeof svgTransformList.consolidate !== 'function') {
            Object.getPrototypeOf(svgTransformList).consolidate = () => null;
        }

        // happy-dom has no layout engine so SVGLength throws for relative lengths, which d3 hits
        // when reading the svg dimensions while applying zoom transforms
        const svgLengthPrototype = Object.getPrototypeOf(
            document.createElementNS('http://www.w3.org/2000/svg', 'svg').width.baseVal
        );
        const valueDescriptor = Object.getOwnPropertyDescriptor(svgLengthPrototype, 'value');
        if (valueDescriptor?.get) {
            Object.defineProperty(svgLengthPrototype, 'value', {
                ...valueDescriptor,
                get(): number {
                    try {
                        return valueDescriptor.get!.call(this);
                    } catch {
                        return 0;
                    }
                }
            });
        }
    });

    const emptySelection: any = {
        empty: () => true
    };

    const selectionOf = (datum: any): any => ({
        empty: () => false,
        datum: () => datum
    });

    function eventNode(
        id: string,
        eventType: string,
        parentUuids: string[] = [],
        childUuids: string[] = []
    ): LineageNode {
        return {
            id,
            flowFileUuid: `${id}-uuid`,
            parentUuids,
            childUuids,
            clusterNodeIdentifier: '',
            type: 'EVENT',
            eventType,
            millis: 1,
            timestamp: ''
        };
    }

    function flowfileNode(uuid: string): LineageNode {
        return {
            id: uuid,
            flowFileUuid: uuid,
            parentUuids: [],
            childUuids: [],
            clusterNodeIdentifier: '',
            type: 'FLOWFILE',
            eventType: '',
            millis: 1,
            timestamp: ''
        };
    }

    function finishedLineage(nodes: LineageNode[], links: LineageLink[] = []): Lineage {
        return {
            id: '1',
            uri: '',
            submissionTime: '',
            expiration: '',
            percentCompleted: 100,
            finished: true,
            request: {
                lineageRequestType: 'FLOWFILE',
                clusterNodeId: 'node-1'
            },
            results: {
                nodes,
                links
            }
        };
    }

    function getMenuItem(text: string): ContextMenuItemDefinition {
        const menuItem = component.ROOT_MENU.menuItems.find((menuItem) => menuItem.text === text);
        if (!menuItem) {
            throw new Error(`Menu item with text '${text}' not found`);
        }
        return menuItem;
    }

    // waits for the macrotask which submits the next expansion of an expand all run
    async function awaitNextExpansion(): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [LineageComponent]
        });
        fixture = TestBed.createComponent(LineageComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();

        submittedQueries = [];
        component.submitLineageQuery.subscribe((request) => submittedQueries.push(request));
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    describe('expand all menu item visibility', () => {
        it('should hide all expand all items when there is no lineage', () => {
            expect(getMenuItem('Find all parents').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all').condition?.(emptySelection)).toBe(false);
        });

        it('should show expand all children when an expandable event has missing children', () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a', 'b']), flowfileNode('a')]);

            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(true);
            expect(getMenuItem('Find all parents').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all').condition?.(emptySelection)).toBe(true);
        });

        it('should show find all parents when an expandable event has missing parents', () => {
            component.lineage = finishedLineage([eventNode('e1', 'JOIN', ['p1', 'p2'], ['c']), flowfileNode('c')]);

            expect(getMenuItem('Find all parents').condition?.(emptySelection)).toBe(true);
            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all').condition?.(emptySelection)).toBe(true);
        });

        it('should hide all expand all items when a node is selected', () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', ['p'], ['a'])]);
            const selection = selectionOf(eventNode('e1', 'FORK', ['p'], ['a']));

            expect(getMenuItem('Find all parents').condition?.(selection)).toBe(false);
            expect(getMenuItem('Expand all children').condition?.(selection)).toBe(false);
            expect(getMenuItem('Expand all').condition?.(selection)).toBe(false);
        });

        it('should hide all expand all items when the graph is fully expanded', () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a']), flowfileNode('a')]);

            expect(getMenuItem('Find all parents').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all').condition?.(emptySelection)).toBe(false);
        });

        it('should not consider SPAWN events since the backend cannot expand them', () => {
            component.lineage = finishedLineage([eventNode('e1', 'SPAWN', ['p'], ['a'])]);

            expect(getMenuItem('Find all parents').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(false);
            expect(getMenuItem('Expand all').condition?.(emptySelection)).toBe(false);
        });

        it('should still support expanding and collapsing SPAWN events through the node menu', () => {
            const selection = selectionOf({ eventType: 'SPAWN' });

            expect(getMenuItem('Find parents').condition?.(selection)).toBe(true);
            expect(getMenuItem('Expand').condition?.(selection)).toBe(true);
            expect(getMenuItem('Collapse').condition?.(selection)).toBe(true);
        });
    });

    describe('expand all', () => {
        it('should submit a query for the first candidate', () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a', 'b']), flowfileNode('a')]);

            getMenuItem('Expand all children').action?.(emptySelection);

            expect(submittedQueries).toEqual([
                {
                    lineageRequestType: 'CHILDREN',
                    eventId: 'e1',
                    clusterNodeId: 'node-1'
                }
            ]);
        });

        it('should expand newly discovered events and stop when fully expanded', async () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a', 'b']), flowfileNode('a')]);

            getMenuItem('Expand all children').action?.(emptySelection);
            expect(submittedQueries.length).toBe(1);

            // the first expansion completes the children of e1 and introduces another expandable event
            component.lineage = finishedLineage([flowfileNode('b'), eventNode('e2', 'CLONE', [], ['c'])]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(2);
            expect(submittedQueries[1]).toEqual({
                lineageRequestType: 'CHILDREN',
                eventId: 'e2',
                clusterNodeId: 'node-1'
            });

            // the second expansion completes the children of e2, nothing remains to expand
            component.lineage = finishedLineage([flowfileNode('c')]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(2);
            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(false);
        });

        it('should expand both directions when expanding all', async () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', ['p'], ['a'])]);

            getMenuItem('Expand all').action?.(emptySelection);
            expect(submittedQueries).toEqual([
                {
                    lineageRequestType: 'PARENTS',
                    eventId: 'e1',
                    clusterNodeId: 'node-1'
                }
            ]);

            component.lineage = finishedLineage([flowfileNode('p')]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(2);
            expect(submittedQueries[1]).toEqual({
                lineageRequestType: 'CHILDREN',
                eventId: 'e1',
                clusterNodeId: 'node-1'
            });

            component.lineage = finishedLineage([flowfileNode('a')]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(2);
        });

        it('should not resubmit a query for an event whose expansion returned nothing', async () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a'])]);

            getMenuItem('Expand all children').action?.(emptySelection);
            expect(submittedQueries.length).toBe(1);

            // the expansion returned no new nodes, e1 still has missing children but was already queried
            component.lineage = finishedLineage([]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(1);

            // with the run over, the menu item is offered again since a candidate remains
            expect(getMenuItem('Expand all children').condition?.(emptySelection)).toBe(true);
        });

        it('should end the run when a lineage query fails', async () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a'])]);

            getMenuItem('Expand all children').action?.(emptySelection);
            expect(submittedQueries.length).toBe(1);

            component.lineageStatus = 'error';

            // a subsequently completed query should not resume the run
            component.lineage = finishedLineage([eventNode('e2', 'CLONE', [], ['c'])]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(1);
        });

        it('should end the run when the lineage is reset', async () => {
            const reset: EventEmitter<void> = new EventEmitter<void>();
            component.reset = reset;

            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a'])]);

            getMenuItem('Expand all children').action?.(emptySelection);
            expect(submittedQueries.length).toBe(1);

            reset.next();

            // a subsequently completed query should not resume the run
            component.lineage = finishedLineage([eventNode('e2', 'CLONE', [], ['c'])]);
            await awaitNextExpansion();

            expect(submittedQueries.length).toBe(1);
        });

        it('should ignore starting an expand all run while one is active', () => {
            component.lineage = finishedLineage([eventNode('e1', 'FORK', [], ['a'])]);

            const expandAllChildren = getMenuItem('Expand all children');
            expandAllChildren.action?.(emptySelection);
            expandAllChildren.action?.(emptySelection);

            expect(submittedQueries.length).toBe(1);

            // the items are also hidden while the run is active
            expect(expandAllChildren.condition?.(emptySelection)).toBe(false);
        });
    });
});
