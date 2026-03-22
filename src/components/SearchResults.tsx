"use client";

import { useState } from "react";

interface SearchResult {
  videoId: string;
  title: string;
  thumbnail: {
    url: string;
    width: number;
    height: number;
  };
  channelTitle: string;
  description: string;
}

interface SearchResultsProps {
  results: SearchResult[];
  onSelect: (result: SearchResult) => void;
  isVisible: boolean;
  onClose: () => void;
}

export function SearchResults({ results, onSelect, isVisible, onClose }: SearchResultsProps) {
  if (!isVisible || results.length === 0) {
    return null;
  }

  return (
    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-md shadow-lg z-50 max-h-80 overflow-y-auto">
      {results.map((result, index) => (
        <div
          key={result.videoId}
          className="flex items-center p-3 hover:bg-gray-50 cursor-pointer border-b border-gray-100 last:border-b-0"
          onClick={() => {
            onSelect(result);
            onClose();
          }}
        >
          <img
            src={result.thumbnail.url}
            alt={result.title}
            className="w-12 h-12 rounded object-cover mr-3"
          />
          <div className="flex-1 min-w-0">
            <h4 className="text-sm font-medium text-gray-900 truncate">
              {result.title}
            </h4>
            <div className="flex items-center space-x-2">
              <p className="text-xs text-gray-500 truncate">
                by {result.channelTitle}
              </p>
              <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded">
                Not playing
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}