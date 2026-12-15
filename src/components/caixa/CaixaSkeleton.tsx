import React from 'react'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export const CaixaSkeleton: React.FC = () => {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Header Skeleton */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-6 border-b border-[#E7E5E4]">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-28 bg-[#E7E5E4]" />
            <Skeleton className="h-6 w-20 rounded-full bg-[#E7E5E4]" />
          </div>
          <Skeleton className="h-4 w-64 bg-[#E7E5E4]" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-44 bg-[#E7E5E4]" />
          <Skeleton className="h-10 w-10 bg-[#E7E5E4]" />
          <Skeleton className="h-10 w-36 bg-[#E7E5E4]" />
        </div>
      </div>

      {/* Cards Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i} className="border-[#E7E5E4] shadow-2xs">
            <CardContent className="p-5 flex items-center justify-between">
              <div className="space-y-2">
                <Skeleton className="h-3 w-20 bg-[#E7E5E4]" />
                <Skeleton className="h-7 w-28 bg-[#E7E5E4]" />
              </div>
              <Skeleton className="w-10 h-10 rounded-lg bg-[#E7E5E4]" />
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filter and Table Skeleton */}
      <Card className="border-[#E7E5E4] shadow-2xs">
        <CardHeader className="p-4 border-b border-[#E7E5E4]">
          <div className="flex flex-col sm:flex-row gap-3">
            <Skeleton className="h-9 flex-1 bg-[#E7E5E4]" />
            <Skeleton className="h-9 w-48 bg-[#E7E5E4]" />
            <Skeleton className="h-9 w-36 bg-[#E7E5E4]" />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="space-y-3 p-4">
            {[1, 2, 3, 4, 5].map((row) => (
              <div
                key={row}
                className="flex items-center justify-between py-2 border-b border-[#E7E5E4]/50"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="w-8 h-8 rounded-full bg-[#E7E5E4]" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-44 bg-[#E7E5E4]" />
                    <Skeleton className="h-3 w-24 bg-[#E7E5E4]" />
                  </div>
                </div>
                <Skeleton className="h-6 w-20 rounded-full bg-[#E7E5E4]" />
                <Skeleton className="h-5 w-24 bg-[#E7E5E4]" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
export default CaixaSkeleton
