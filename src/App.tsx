// src/App.tsx

import { useState, useEffect, useCallback } from 'react';
import NetworkGraph from './components/NetworkGraph';
import Sidebar from './components/Sidebar';
import RightSidebar from './components/RightSidebar';
import MobileBottomNav from './components/MobileBottomNav';
import { WelcomeModal } from './components/WelcomeModal';
import { NetworkBuilder } from './services/networkBuilder';
import { 
  fetchStats, 
  fetchRelationships, 
  fetchActorRelationships, 
  fetchTagClusters, 
  fetchActorCounts 
} from './api';
import type { 
  Stats, 
  Relationship, 
  TagCluster, 
  NetworkBuilderState, 
  FilteredGraph,
  GraphNode,
  GraphLink 
} from './types';

function App() {
  const isMobile = window.innerWidth < 1024;

  // Build mode state
  const [buildMode, setBuildMode] = useState<'topDown' | 'bottomUp'>('topDown'); // ✅ UPDATED: Changed naming
  
  // Bottom-up builder state
  const [fullGraph, setFullGraph] = useState<{ nodes: GraphNode[], links: GraphLink[] }>({ 
    nodes: [], 
    links: [] 
  });
  const [builder, setBuilder] = useState<NetworkBuilder | null>(null);
  const [displayGraph, setDisplayGraph] = useState<FilteredGraph>({
    nodes: [],
    links: [],
    truncated: false,
    matchedCount: 0
  });

  const [displayGraphInfo, setDisplayGraphInfo] = useState<{
    nodeCount: number;
    linkCount: number; // ✅ ADDED
    truncated: boolean;
    matchedCount: number;
  } | null>(null);

  // ✅ ADDED: Track top-down graph stats
  const [topDownGraphInfo, setTopDownGraphInfo] = useState<{
    nodeCount: number;
    linkCount: number;
  } | null>(null);

  // Existing state
  const [stats, setStats] = useState<Stats | null>(null);
  const [tagClusters, setTagClusters] = useState<TagCluster[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [bottomUpSearchKeywords, setBottomUpSearchKeywords] = useState('');
  const [totalBeforeLimit, setTotalBeforeLimit] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [selectedActor, setSelectedActor] = useState<string | null>(null);
  const [actorRelationships, setActorRelationships] = useState<Relationship[]>([]);
  const [actorTotalBeforeFilter, setActorTotalBeforeFilter] = useState<number>(0);
  const [limit, setLimit] = useState(5000);
  const [maxHops, setMaxHops] = useState<number | null>(1500);
  const [minDensity, setMinDensity] = useState(50);
  const [enabledClusterIds, setEnabledClusterIds] = useState<Set<number>>(new Set());
  const [enabledCategories, setEnabledCategories] = useState<Set<string>>(new Set());
  const [enabledNodeTypes, setEnabledNodeTypes] = useState<Set<string>>(new Set(['index', 'entity', 'concept'])); // ✅ ADDED
  const [yearRange, setYearRange] = useState<[number, number]>([1980, 2025]);
  const [includeUndated, setIncludeUndated] = useState(false);
  const [keywords, setKeywords] = useState('');
  const [actorTotalCounts, setActorTotalCounts] = useState<Record<string, number>>({});
  const [showWelcome, setShowWelcome] = useState(() => {
    return !localStorage.getItem('hasSeenWelcome');
  });
  const [isInitialized, setIsInitialized] = useState(false);

  // Convert graph nodes/links to relationships for the existing renderer
  const convertGraphToRelationships = useCallback((nodes: GraphNode[], links: GraphLink[]): Relationship[] => {
    return links.map((link, idx) => {
      const sourceNode = nodes.find(n => n.id === (typeof link.source === 'string' ? link.source : link.source.id));
      const targetNode = nodes.find(n => n.id === (typeof link.target === 'string' ? link.target : link.target.id));
      
      return {
        id: idx,
        doc_id: sourceNode?.id || '',
        timestamp: link.timestamp || null,
        actor: sourceNode?.name || sourceNode?.id || '',
        action: link.action || link.edge_type || 'relationship',
        target: targetNode?.name || targetNode?.id || '',
        location: link.location || null,
        tags: [],
        actor_type: sourceNode?.node_type,
        target_type: targetNode?.node_type,
        actor_id: sourceNode?.id,
        target_id: targetNode?.id,
      };
    });
  }, []);

  // Load full graph data for bottom-up builder on mount
  useEffect(() => {
    const loadGraphData = async () => {
      try {
        console.log('Loading graph data for network builder...');
        
        const apiModule = await import('./api');
        
        if (typeof apiModule.loadGraph === 'function') {
          const data = await apiModule.loadGraph();
          
          console.log('✅ Graph data loaded successfully:', {
            nodes: data.nodes.length,
            links: data.links.length,
            sampleNode: data.nodes[0]
          });
          
          setFullGraph(data);
          setBuilder(new NetworkBuilder(data.nodes, data.links));
          
          setDisplayGraph({
            nodes: data.nodes,
            links: data.links,
            truncated: false,
            matchedCount: data.nodes.length
          });
        } else {
          throw new Error('loadGraph function not found in api module');
        }
      } catch (err) {
        console.error('❌ Failed to load graph data:', err);
        
        if (err instanceof Error) {
          if (err.message.includes('404') || err.message.includes('Failed to load graph data')) {
            console.error('📝 Make sure title26_graph.json exists in the /public folder');
          }
        }
        
        setFullGraph({ nodes: [], links: [] });
      }
    };
    
    loadGraphData();
  }, []);

  // Compute stats from loaded graph data
  useEffect(() => {
    if (fullGraph.nodes.length > 0) {
      const indexNodes = fullGraph.nodes.filter(n => n.node_type === 'index').length;
      const entityNodes = fullGraph.nodes.filter(n => n.node_type === 'entity').length;
      const conceptNodes = fullGraph.nodes.filter(n => n.node_type === 'concept').length;
      
      const definitionLinks = fullGraph.links.filter(l => l.edge_type === 'definition').length;
      const referenceLinks = fullGraph.links.filter(l => l.edge_type === 'reference').length;
      const hierarchyLinks = fullGraph.links.filter(l => l.edge_type === 'hierarchy').length;
      
      setStats({
        totalDocuments: { count: indexNodes },
        totalTriples: { count: fullGraph.links.length },
        totalActors: { count: entityNodes + conceptNodes },
        categories: [
          { category: 'definition', count: definitionLinks },
          { category: 'reference', count: referenceLinks },
          { category: 'hierarchy', count: hierarchyLinks }
        ]
      });
      
      setEnabledCategories(new Set(['definition', 'reference', 'hierarchy']));
      setIsInitialized(true);
    }
  }, [fullGraph]);

  // Load data when filters change (only in top-down mode)
  useEffect(() => {
    if (isInitialized && buildMode === 'topDown') {
      loadData();
    }
  }, [isInitialized, buildMode, limit, enabledClusterIds, enabledCategories, enabledNodeTypes, yearRange, includeUndated, keywords, maxHops]); // ✅ ADDED: enabledNodeTypes

  // ✅ ADDED: Re-run search when filters change in bottom-up mode
  useEffect(() => {
    if (buildMode === 'bottomUp' && bottomUpSearchKeywords) {
      console.log('🔄 Filter changed in bottom-up mode - re-running search');
      // Trigger a new search with the existing keywords
      const params = {
        keywords: bottomUpSearchKeywords,
        expansionDegree: 1, // You might want to store this in state
        maxNodes: maxHops || 1500,
        nodeTypes: Array.from(enabledNodeTypes),
        edgeTypes: Array.from(enabledCategories),
        searchFields: ['text', 'display_label', 'entity', 'concept', 'definition'],
        searchLogic: 'OR' as const,
        nodeRankingMode: 'global' as const
      };
      executeBottomUpSearch(params);
    }
  }, [enabledNodeTypes, enabledCategories, buildMode, bottomUpSearchKeywords, maxHops, limit]);

  const loadData = async () => {
    console.log('=== loadData called (top-down mode) ===');
    console.log('limit:', limit);
    console.log('maxHops:', maxHops);
    console.log('enabledCategories:', Array.from(enabledCategories));
    console.log('enabledNodeTypes:', Array.from(enabledNodeTypes)); // ✅ ADDED

    try {
      setLoading(true);
      const clusterIds = Array.from(enabledClusterIds);
      const categories = Array.from(enabledCategories);
      const [relationshipsResponse, actorCounts] = await Promise.all([
        fetchRelationships(limit, clusterIds, categories, yearRange, includeUndated, keywords, maxHops),
        fetchActorCounts(300)
      ]);
      
      // Apply node count limit if maxHops is set
      let filteredRelationships = relationshipsResponse.relationships;
      
      if (maxHops !== null && maxHops < relationshipsResponse.relationships.length) {
        const nodeSet = new Set<string>();
        const nodeDegree = new Map<string, number>();
        
        relationshipsResponse.relationships.forEach(rel => {
          const actorId = rel.actor_id ?? rel.actor;
          const targetId = rel.target_id ?? rel.target;
          
          nodeSet.add(actorId);
          nodeSet.add(targetId);
          
          nodeDegree.set(actorId, (nodeDegree.get(actorId) || 0) + 1);
          nodeDegree.set(targetId, (nodeDegree.get(targetId) || 0) + 1);
        });
        
        if (nodeSet.size > maxHops) {
          const sortedNodes = Array.from(nodeDegree.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, maxHops)
            .map(([nodeId]) => nodeId);
          
          const allowedNodes = new Set(sortedNodes);
          
          filteredRelationships = relationshipsResponse.relationships.filter(rel => {
            const actorId = rel.actor_id ?? rel.actor;
            const targetId = rel.target_id ?? rel.target;
            return allowedNodes.has(actorId) && allowedNodes.has(targetId);
          });
        }
      }

      // ✅ ADDED: Filter by node types
      if (enabledNodeTypes.size > 0 && enabledNodeTypes.size < 3) {
        filteredRelationships = filteredRelationships.filter(rel => {
          const actorType = rel.actor_type;
          const targetType = rel.target_type;
          return (actorType && enabledNodeTypes.has(actorType)) || 
                 (targetType && enabledNodeTypes.has(targetType));
        });
      }
      
      setRelationships(filteredRelationships);
      setTotalBeforeLimit(relationshipsResponse.totalBeforeLimit);
      setActorTotalCounts(actorCounts);

      // ✅ ADDED: Calculate top-down graph info
      const uniqueNodes = new Set<string>();
      filteredRelationships.forEach(rel => {
        uniqueNodes.add(rel.actor_id ?? rel.actor);
        uniqueNodes.add(rel.target_id ?? rel.target);
      });
      setTopDownGraphInfo({
        nodeCount: uniqueNodes.size,
        linkCount: filteredRelationships.length
      });

      // ✅ ADDED: Clear bottom-up info in top-down mode
      setDisplayGraphInfo(null);

    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleActorClick = useCallback((actorName: string | null) => {
    setSelectedActor(prev => {
      if (actorName === null) return null;
      if (prev === actorName) return null;
      return actorName;
    });
  }, []);

  const toggleCluster = useCallback((clusterId: number) => {
    setEnabledClusterIds(prev => {
      const next = new Set(prev);
      if (next.has(clusterId)) {
        next.delete(clusterId);
      } else {
        next.add(clusterId);
      }
      return next;
    });
  }, []);

  const toggleCategory = useCallback((category: string) => {
    setEnabledCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }, []);

  // ✅ ADDED: Toggle node type
  const toggleNodeType = useCallback((nodeType: string) => {
    setEnabledNodeTypes(prev => {
      const next = new Set(prev);
      if (next.has(nodeType)) {
        next.delete(nodeType);
      } else {
        next.add(nodeType);
      }
      return next;
    });
  }, []);

  const handleCloseWelcome = useCallback(() => {
    localStorage.setItem('hasSeenWelcome', 'true');
    setShowWelcome(false);
  }, []);

  // Fetch actor-specific relationships
  useEffect(() => {
    if (!selectedActor) {
      setActorRelationships([]);
      setActorTotalBeforeFilter(0);
      return;
    }

    if (buildMode === 'topDown') {
      const loadActorRelationships = async () => {
        try {
          const clusterIds = Array.from(enabledClusterIds);
          const categories = Array.from(enabledCategories);
          const response = await fetchActorRelationships(
            selectedActor, 
            clusterIds, 
            categories, 
            yearRange, 
            includeUndated, 
            keywords, 
            maxHops
          );
          setActorRelationships(response.relationships);
          setActorTotalBeforeFilter(response.totalBeforeFilter);
        } catch (error) {
          console.error('Error loading actor relationships:', error);
          setActorRelationships([]);
          setActorTotalBeforeFilter(0);
        }
      };
      loadActorRelationships();
    } else {
      const nodeId = displayGraph.nodes.find(n => n.name === selectedActor)?.id;
      if (nodeId) {
        const relatedLinks = displayGraph.links.filter(link => {
          const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
          const targetId = typeof link.target === 'string' ? link.target : link.target.id;
          return sourceId === nodeId || targetId === nodeId;
        });
        
        const relationships = convertGraphToRelationships(displayGraph.nodes, relatedLinks);
        setActorRelationships(relationships);
        setActorTotalBeforeFilter(relationships.length);
      }
    }
  }, [buildMode, selectedActor, enabledClusterIds, enabledCategories, yearRange, includeUndated, keywords, maxHops, displayGraph, convertGraphToRelationships]);

  const executeBottomUpSearch = useCallback((params: {
  keywords: string;
  expansionDegree: number;
  maxNodes: number;
  nodeTypes: string[];
  edgeTypes: string[];
  searchFields: string[];
  searchLogic: 'AND' | 'OR';
  nodeRankingMode: 'global' | 'subgraph';
}) => {
  console.log('=== Executing bottom-up search ===');
  console.log('Params:', params);

  if (!builder) {
    console.error('Builder not initialized yet');
    return;
  }

  if (params.searchFields.length === 0) {
    console.warn('No search fields selected');
    return;
  }

  setLoading(true);
  
  // ✅ Clear top-down data
  setRelationships([]);
  setTopDownGraphInfo(null);

  try {
    const terms = params.keywords.split(',').map(t => t.trim()).filter(t => t);
    
    console.log('=== Building Network from Keyword Search ===');
    console.log('Search keywords:', terms);
    console.log('Max nodes:', params.maxNodes);
    console.log('Max relationships (limit):', limit); // ✅ Log the limit
    
    const builderState: NetworkBuilderState = {
      searchTerms: terms,
      searchFields: params.searchFields,
      allowedNodeTypes: params.nodeTypes as ('index' | 'entity' | 'concept')[],
      allowedEdgeTypes: params.edgeTypes as ('definition' | 'reference' | 'hierarchy')[],
      allowedTitles: [],
      allowedSections: [],
      seedNodeIds: [],
      expansionDepth: params.expansionDegree,
      maxNodesPerExpansion: 100,
      maxTotalNodes: params.maxNodes
    };
    
    const filtered = builder.buildNetwork(builderState, params.searchLogic, params.nodeRankingMode);
    
    console.log('=== Build Complete ===');
    console.log('Result:', {
      nodes: filtered.nodes.length,
      links: filtered.links.length,
      truncated: filtered.truncated,
      matchedCount: filtered.matchedCount
    });

    if (filtered.nodes.length === 0) {
      console.warn('No nodes matched search criteria with current filters');
    }

    // ✅ NEW: Apply relationship limit
    let finalLinks = filtered.links;
    let linksTruncated = false;
    
    if (finalLinks.length > limit) {
      console.log(`⚠️ Truncating links from ${finalLinks.length} to ${limit}`);
      
      // Sort links by combined degree of source and target nodes to keep most important connections
      const nodeDegrees = new Map<string, number>();
      filtered.links.forEach(link => {
        const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
        const targetId = typeof link.target === 'string' ? link.target : link.target.id;
        nodeDegrees.set(sourceId, (nodeDegrees.get(sourceId) || 0) + 1);
        nodeDegrees.set(targetId, (nodeDegrees.get(targetId) || 0) + 1);
      });
      
      finalLinks = [...filtered.links]
        .sort((a, b) => {
          const sourceA = typeof a.source === 'string' ? a.source : a.source.id;
          const targetA = typeof a.target === 'string' ? a.target : a.target.id;
          const sourceB = typeof b.source === 'string' ? b.source : b.source.id;
          const targetB = typeof b.target === 'string' ? b.target : b.target.id;
          
          const degreeA = (nodeDegrees.get(sourceA) || 0) + (nodeDegrees.get(targetA) || 0);
          const degreeB = (nodeDegrees.get(sourceB) || 0) + (nodeDegrees.get(targetB) || 0);
          
          return degreeB - degreeA;
        })
        .slice(0, limit);
      
      linksTruncated = true;
    }

    // ✅ NEW: Keep only nodes that appear in the final links
    const nodesInFinalLinks = new Set<string>();
    finalLinks.forEach(link => {
      const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
      const targetId = typeof link.target === 'string' ? link.target : link.target.id;
      nodesInFinalLinks.add(sourceId);
      nodesInFinalLinks.add(targetId);
    });
    
    const finalNodes = filtered.nodes.filter(n => nodesInFinalLinks.has(n.id));

    const actualTruncated = filtered.truncated || linksTruncated;
    const actualNodeCount = finalNodes.length;

    console.log('Final result after relationship limit:', {
      nodes: actualNodeCount,
      links: finalLinks.length,
      truncated: actualTruncated
    });

    setDisplayGraph({
      nodes: finalNodes,
      links: finalLinks,
      truncated: actualTruncated,
      matchedCount: filtered.matchedCount
    });

    setDisplayGraphInfo({
      nodeCount: actualNodeCount,
      linkCount: finalLinks.length,
      truncated: actualTruncated,
      matchedCount: filtered.matchedCount
    });

  } catch (error) {
    console.error('Error building network:', error);
  } finally {
    setLoading(false);
  }
}, [builder, limit]); // ✅ Add limit to dependencies


  // Handle bottom-up network building
  const handleBottomUpSearch = useCallback((params: {
    keywords: string;
    expansionDegree: number;
    maxNodes: number;
    nodeTypes: string[];
    edgeTypes: string[];
    searchFields: string[];
    searchLogic: 'AND' | 'OR';
    nodeRankingMode: 'global' | 'subgraph';
  }) => {
    console.log('=== Keyword search triggered ===');
    console.log('Params received:', params);
    
    if (!builder) {
      console.error('Builder not initialized yet');
      alert('Network builder is not ready. Please wait for the data to load.');
      return;
    }
    
    if (!params.keywords.trim()) {
      console.warn('No search keywords provided');
      alert('Please enter some keywords to search for (e.g., "tax")');
      return;
    }

    if (params.searchFields.length === 0) {
      alert('Please select at least one field to search in.');
      return;
    }
    
    setBottomUpSearchKeywords(params.keywords);
    setBuildMode('bottomUp');
    executeBottomUpSearch({
  ...params,
  maxNodes: maxHops || 1500 // Use the Graph Settings slider
});
}, [builder, executeBottomUpSearch, maxHops]);

  // Start new network (switch to bottom-up mode)
  const handleStartNewNetwork = useCallback(() => {
    setBuildMode('bottomUp');
    setKeywords('');
    setBottomUpSearchKeywords('');
    setRelationships([]);
    setDisplayGraph({
      nodes: [],
      links: [],
      truncated: false,
      matchedCount: 0
    });
    setDisplayGraphInfo(null);
    setTopDownGraphInfo(null);
    setSelectedActor(null);
    setActorRelationships([]);
  }, []);

  // Reset to top-down mode
  const handleResetToTopDown = useCallback(() => {
    setBuildMode('topDown');
    setBottomUpSearchKeywords('');
    setDisplayGraphInfo(null);
    setSelectedActor(null);
    setActorRelationships([]);
    loadData();
  }, []);

  console.log('=== Rendering App ===');
  console.log('buildMode:', buildMode);
  console.log('displayGraph:', { nodes: displayGraph.nodes.length, links: displayGraph.links.length });
  console.log('relationships:', relationships.length);

  return (
    <div className="flex h-screen bg-gray-900 text-white">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block">
        <Sidebar
          stats={stats}
          selectedActor={selectedActor}
          onActorSelect={setSelectedActor}
          limit={limit}
          onLimitChange={setLimit}
          maxHops={maxHops}
          onMaxHopsChange={setMaxHops}
          minDensity={minDensity}
          onMinDensityChange={setMinDensity}
          tagClusters={tagClusters}
          enabledClusterIds={enabledClusterIds}
          onToggleCluster={toggleCluster}
          enabledCategories={enabledCategories}
          onToggleCategory={toggleCategory}
          enabledNodeTypes={enabledNodeTypes} // ✅ ADDED
          onToggleNodeType={toggleNodeType} // ✅ ADDED
          yearRange={yearRange}
          onYearRangeChange={setYearRange}
          includeUndated={includeUndated}
          onIncludeUndatedChange={setIncludeUndated}
          keywords={keywords}
          onKeywordsChange={setKeywords}
          buildMode={buildMode}
          onStartNewNetwork={handleStartNewNetwork}
          onResetToTopDown={handleResetToTopDown}
          onBottomUpSearch={handleBottomUpSearch}
          displayGraphInfo={displayGraphInfo} // ✅ UPDATED: Always pass (not conditional)
          topDownGraphInfo={topDownGraphInfo} // ✅ ADDED
        />
      </div>

      {/* Main Graph Area */}
      <div className="flex-1 relative pb-16 lg:pb-0">
        {buildMode === 'bottomUp' && displayGraph.truncated && (
          <div className="absolute top-4 left-4 z-10 bg-yellow-100 border border-yellow-400 text-yellow-900 px-4 py-2 rounded shadow-lg">
            ⚠ Showing {displayGraph.nodes.length} of {displayGraph.matchedCount} matching nodes
          </div>
        )}

        {loading ? (
  <div className="flex items-center justify-center h-full bg-gray-900">
    <div className="text-center">
      <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-blue-500 mx-auto mb-4"></div>
      <p className="text-gray-400">Loading network data...</p>
    </div>
  </div>
) : (
          <NetworkGraph
            graphData={buildMode === 'bottomUp' ? displayGraph : undefined}
            relationships={buildMode === 'topDown' ? relationships : undefined}
            selectedActor={selectedActor}
            onActorClick={handleActorClick}
            minDensity={minDensity}
            actorTotalCounts={actorTotalCounts}
            enabledCategories={enabledCategories} // ✅ ADDED: Pass filters to graph
            enabledNodeTypes={enabledNodeTypes} // ✅ ADDED
          />
        )}
      </div>

      {/* Desktop Right Sidebar */}
      {selectedActor && (
        <div className="hidden lg:block">
          <RightSidebar
            selectedActor={selectedActor}
            relationships={actorRelationships}
            totalRelationships={actorTotalBeforeFilter}
            onClose={() => setSelectedActor(null)}
            yearRange={yearRange}
            keywords={buildMode === 'bottomUp' ? bottomUpSearchKeywords : keywords} 
          />
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <div className="lg:hidden">
        <MobileBottomNav
          stats={stats}
          selectedActor={selectedActor}
          onActorSelect={setSelectedActor}
          limit={limit}
          onLimitChange={setLimit}
          tagClusters={tagClusters}
          enabledClusterIds={enabledClusterIds}
          onToggleCluster={toggleCluster}
          enabledCategories={enabledCategories}
          onToggleCategory={toggleCategory}
          relationships={selectedActor ? actorRelationships : relationships}
        />
      </div>

      {/* Welcome Modal */}
      <WelcomeModal isOpen={showWelcome} onClose={handleCloseWelcome} />
    </div>
  );
}

export default App;
