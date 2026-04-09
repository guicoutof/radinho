"use client";

import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchResults } from "@/components/SearchResults";
import type { SearchResult } from "@/lib/types";

interface SearchPanelProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  searchResults: SearchResult[];
  showSearchResults: boolean;
  onShowSearchResults: (show: boolean) => void;
  onSearch: () => void;
  onResultSelect: (result: SearchResult) => void;
  isSearching?: boolean;
}

export function SearchPanel({
  searchQuery,
  onSearchQueryChange,
  searchResults,
  showSearchResults,
  onShowSearchResults,
  onSearch,
  onResultSelect,
  isSearching = false,
}: SearchPanelProps) {
  return (
    <div className="p-4 border-b border-slate-700 relative">
      <div className="flex space-x-2">
        <div className="flex-1 relative">
          <Input
            type="text"
            placeholder="Search for songs, artists, genres..."
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onSearch();
              }
            }}
            className="bg-slate-700 border-slate-600 text-white placeholder-slate-400 text-sm disabled:opacity-50"
            disabled={isSearching}
          />
          <SearchResults
            results={searchResults}
            onSelect={onResultSelect}
            isVisible={showSearchResults}
            onClose={() => onShowSearchResults(false)}
          />
        </div>
        <Button
          size="sm"
          className="bg-pink-500 hover:bg-pink-600 disabled:opacity-50"
          onClick={onSearch}
          disabled={isSearching}
        >
          <Search className="w-4 h-4" />
        </Button>
      </div>
      <p className="text-slate-400 text-xs mt-2 italic">
        Click search or press Enter to find music...
      </p>
    </div>
  );
}
